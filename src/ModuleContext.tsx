import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import {
  createErpDoc,
  fetchCollectionOnce,
  saveErpSettingsPartial,
  subscribeErpSettingsDoc,
  updateErpDoc,
} from './lib/erpDb';
import {
  addDaysIso,
  computeEffectiveStatus,
  createDefaultSubscriptionsState,
  FULL_PACK_BUNDLE_DISCOUNT,
  isModuleEntitled,
  MODULE_BY_ID,
  MODULES_CATALOG,
  normalizeSubscriptionsState,
  TAB_TO_MODULE_ID,
  type BillingCycle,
  type ErpModuleId,
  type ErpSubscriptionsState,
  type ModuleStatus,
  type ModuleSubscriptionRecord,
  type PaymentMethodSub,
  type SubscriptionInvoiceRecord,
} from './lib/modulesCatalog';

interface SubscribeParams {
  moduleIds: ErpModuleId[];
  billingCycle: BillingCycle;
  paymentMethod: PaymentMethodSub;
  paymentAccount?: string;
  exchangeRate: number;
  applyFullPackDiscount?: boolean;
}

interface ModuleContextValue {
  subscriptionsState: ErpSubscriptionsState;
  activeModuleCount: number;
  trialModuleCount: number;
  monthlyEquivalentUSD: number;
  isModuleUnlocked: (moduleId: ErpModuleId) => boolean;
  isTabUnlocked: (tabId: string) => boolean;
  getModuleRecord: (moduleId: ErpModuleId) => ModuleSubscriptionRecord;
  getModuleStatus: (moduleId: ErpModuleId) => ModuleStatus;
  startModuleTrial: (moduleId: ErpModuleId) => Promise<void>;
  activateAllTrials: () => Promise<number>;
  subscribeToModules: (params: SubscribeParams) => Promise<SubscriptionInvoiceRecord>;
  toggleAutoRenew: (moduleId: ErpModuleId) => Promise<void>;
  suspendModule: (moduleId: ErpModuleId) => Promise<void>;
}

const ModuleContext = createContext<ModuleContextValue | undefined>(undefined);

export function ModuleProvider({ children }: { children: ReactNode }) {
  const { authReady, currentUser } = useAuth();
  const [subscriptionsState, setSubscriptionsState] = useState<ErpSubscriptionsState>(() => {
    try {
      const raw = localStorage.getItem('pharmaflow_erp_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.subscriptions) {
          return normalizeSubscriptionsState(parsed.subscriptions);
        }
      }
    } catch {
      // ignore
    }
    return createDefaultSubscriptionsState();
  });

  useEffect(() => {
    if (!authReady) return;
    const unsub = subscribeErpSettingsDoc((cfg) => {
      if (cfg?.subscriptions) {
        setSubscriptionsState(normalizeSubscriptionsState(cfg.subscriptions));
      }
    });
    return unsub;
  }, [authReady]);

  const persistSubscriptions = useCallback(
    async (nextState: ErpSubscriptionsState, auditAction?: string) => {
      const operator = currentUser?.displayName || currentUser?.email || 'Administrateur';
      const siteId = currentUser?.siteId || 'site1';

      setSubscriptionsState(nextState);
      await saveErpSettingsPartial({ subscriptions: nextState }, operator);

      if (auditAction && currentUser) {
        try {
          await createErpDoc(siteId, 'auditlogs', {
            userId: operator,
            action: auditAction,
            timestamp: new Date().toISOString(),
          });
        } catch {
          // audit non bloquant
        }
      }
    },
    [currentUser]
  );

  const getModuleRecord = useCallback(
    (moduleId: ErpModuleId): ModuleSubscriptionRecord => {
      return subscriptionsState.modules[moduleId] || createDefaultSubscriptionsState().modules[moduleId];
    },
    [subscriptionsState]
  );

  const getModuleStatus = useCallback(
    (moduleId: ErpModuleId): ModuleStatus => {
      return computeEffectiveStatus(getModuleRecord(moduleId));
    },
    [getModuleRecord]
  );

  const isModuleUnlocked = useCallback(
    (moduleId: ErpModuleId): boolean => {
      return isModuleEntitled(getModuleRecord(moduleId));
    },
    [getModuleRecord]
  );

  const isTabUnlocked = useCallback(
    (tabId: string): boolean => {
      if (tabId === 'settings' || tabId === 'modules') return true;
      const moduleId = TAB_TO_MODULE_ID[tabId];
      if (!moduleId) return true;
      return isModuleUnlocked(moduleId);
    },
    [isModuleUnlocked]
  );

  const startModuleTrial = useCallback(
    async (moduleId: ErpModuleId) => {
      const spec = MODULE_BY_ID[moduleId];
      const existing = getModuleRecord(moduleId);
      if (existing.trialUsed && computeEffectiveStatus(existing) !== 'inactive') {
        throw new Error(`L'essai gratuit de 14 jours pour « ${spec.shortName} » a déjà été utilisé.`);
      }

      const now = new Date();
      const expiresAt = addDaysIso(now, 14);
      const nextModules: Record<ErpModuleId, ModuleSubscriptionRecord> = {
        ...subscriptionsState.modules,
        [moduleId]: {
          ...existing,
          moduleId,
          status: 'trial',
          billingCycle: 'monthly',
          startedAt: now.toISOString(),
          expiresAt,
          autoRenew: false,
          trialUsed: true,
        },
      };

      const nextState: ErpSubscriptionsState = {
        ...subscriptionsState,
        modules: nextModules,
        updatedAt: now.toISOString(),
      };

      await persistSubscriptions(
        nextState,
        `Activation Essai Gratuit 14j du module : ${spec.name}`
      );
    },
    [getModuleRecord, persistSubscriptions, subscriptionsState]
  );

  const activateAllTrials = useCallback(async (): Promise<number> => {
    const now = new Date();
    const expiresAt = addDaysIso(now, 14);
    const nextModules = { ...subscriptionsState.modules };
    let activatedCount = 0;

    for (const mod of MODULES_CATALOG) {
      const existing = getModuleRecord(mod.id);
      const eff = computeEffectiveStatus(existing);
      if (eff === 'inactive' || eff === 'expired') {
        nextModules[mod.id] = {
          ...existing,
          moduleId: mod.id,
          status: 'trial',
          billingCycle: 'monthly',
          startedAt: now.toISOString(),
          expiresAt,
          autoRenew: false,
          trialUsed: true,
        };
        activatedCount += 1;
      }
    }

    if (activatedCount > 0) {
      const nextState: ErpSubscriptionsState = {
        ...subscriptionsState,
        modules: nextModules,
        updatedAt: now.toISOString(),
      };
      await persistSubscriptions(
        nextState,
        `Activation Essai 14j groupé sur ${activatedCount} module(s)`
      );
    }

    return activatedCount;
  }, [getModuleRecord, persistSubscriptions, subscriptionsState]);

  const subscribeToModules = useCallback(
    async ({
      moduleIds,
      billingCycle,
      paymentMethod,
      paymentAccount,
      exchangeRate,
      applyFullPackDiscount,
    }: SubscribeParams): Promise<SubscriptionInvoiceRecord> => {
      let targetIds = Array.from(new Set(moduleIds));
      let effectiveCycle = billingCycle;
      let matchedLicense: any = null;
      const siteId = currentUser?.siteId || 'site1';

      if (paymentMethod === 'CLE_LICENCE' && paymentAccount?.trim()) {
        const cleanKey = paymentAccount.trim().toUpperCase();
        const licenses = await fetchCollectionOnce(siteId, 'saas_licenses').catch(() => []);
        matchedLicense = licenses.find(
          (l: any) => String(l.licenseKey || '').toUpperCase() === cleanKey
        );
        if (matchedLicense) {
          if (matchedLicense.status !== 'ACTIVE') {
            throw new Error(`La clé de licence « ${cleanKey} » a déjà été utilisée ou révoquée.`);
          }
          if (Array.isArray(matchedLicense.moduleIds) && matchedLicense.moduleIds.length > 0) {
            targetIds = Array.from(new Set([...targetIds, ...matchedLicense.moduleIds])) as ErpModuleId[];
          }
          if (matchedLicense.cycle === 'annual' || matchedLicense.cycle === 'monthly') {
            effectiveCycle = matchedLicense.cycle;
          }
        }
      }

      const uniqueIds = targetIds;
      if (uniqueIds.length === 0) {
        throw new Error('Veuillez sélectionner au moins un module à activer.');
      }

      const now = new Date();
      const durationDays = effectiveCycle === 'annual' ? 365 : 30;
      const isFullPack =
        applyFullPackDiscount ?? uniqueIds.length === MODULES_CATALOG.length;

      let subtotalUSD = 0;
      const nextModules = { ...subscriptionsState.modules };

      for (const mId of uniqueIds) {
        const spec = MODULE_BY_ID[mId];
        const unitPrice = billingCycle === 'annual' ? spec.annualPriceUSD : spec.monthlyPriceUSD;
        subtotalUSD += unitPrice;

        const currentRec = getModuleRecord(mId);
        const currentExpMs = new Date(currentRec.expiresAt).getTime();
        // Si le module est déjà actif, prolonger à partir de son échéance actuelle
        const baseDate =
          currentRec.status === 'active' && !Number.isNaN(currentExpMs) && currentExpMs > now.getTime()
            ? new Date(currentExpMs)
            : now;

        const newExpiresAt = addDaysIso(baseDate, durationDays);

        nextModules[mId] = {
          moduleId: mId,
          status: 'active',
          billingCycle,
          startedAt:
            currentRec.status === 'active' && currentRec.startedAt
              ? currentRec.startedAt
              : now.toISOString(),
          expiresAt: newExpiresAt,
          autoRenew: true,
          seatsIncluded: currentRec.seatsIncluded || 3,
          lastPaymentRef: paymentAccount || paymentMethod,
          pricePaidUSD: Number(
            (isFullPack ? unitPrice * (1 - FULL_PACK_BUNDLE_DISCOUNT) : unitPrice).toFixed(2)
          ),
          trialUsed: true,
        };
      }

      const discountUSD = isFullPack
        ? Number((subtotalUSD * FULL_PACK_BUNDLE_DISCOUNT).toFixed(2))
        : 0;
      const totalUSD = Number(Math.max(0, subtotalUSD - discountUSD).toFixed(2));
      const totalCDF = Math.round(totalUSD * (exchangeRate || 2230));
      const operator = currentUser?.displayName || currentUser?.email || 'Administrateur';
      const periodEnd = addDaysIso(now, durationDays);

      const invoice: SubscriptionInvoiceRecord = {
        id: `inv-${Date.now()}`,
        invoiceNumber: `ABO-${now.getFullYear()}-${String(Date.now()).slice(-5)}`,
        createdAt: now.toISOString(),
        moduleIds: uniqueIds,
        moduleNames: uniqueIds.map((id) => MODULE_BY_ID[id].shortName),
        billingCycle,
        paymentMethod,
        paymentAccount: paymentAccount?.trim() || undefined,
        subtotalUSD: Number(subtotalUSD.toFixed(2)),
        discountUSD,
        totalUSD,
        totalCDF,
        periodStart: now.toISOString(),
        periodEnd,
        paidBy: operator,
        status: 'PAYE',
      };

      const activeCountAfter = MODULES_CATALOG.filter((m) =>
        isModuleEntitled(nextModules[m.id])
      ).length;

      const nextState: ErpSubscriptionsState = {
        ...subscriptionsState,
        planLabel:
          activeCountAfter === MODULES_CATALOG.length
            ? 'Pack Officine Intégrale'
            : `Officine Modulaire (${activeCountAfter}/${MODULES_CATALOG.length})`,
        modules: nextModules,
        invoices: [invoice, ...subscriptionsState.invoices].slice(0, 100),
        updatedAt: now.toISOString(),
      };

      await persistSubscriptions(
        nextState,
        `Abonnement Module(s) [${invoice.invoiceNumber}] : ${invoice.moduleNames.join(', ')} — $${totalUSD.toFixed(
          2
        )} (${effectiveCycle === 'annual' ? 'Annuel' : 'Mensuel'})`
      );

      if (matchedLicense) {
        await updateErpDoc(siteId, 'saas_licenses', matchedLicense.id, {
          status: 'UTILISEE',
          usedAt: now.toISOString(),
        }).catch(() => {});
      }

      return invoice;
    },
    [currentUser, getModuleRecord, persistSubscriptions, subscriptionsState]
  );

  const toggleAutoRenew = useCallback(
    async (moduleId: ErpModuleId) => {
      const existing = getModuleRecord(moduleId);
      const spec = MODULE_BY_ID[moduleId];
      const nextAuto = !existing.autoRenew;
      const nextState: ErpSubscriptionsState = {
        ...subscriptionsState,
        modules: {
          ...subscriptionsState.modules,
          [moduleId]: {
            ...existing,
            autoRenew: nextAuto,
          },
        },
        updatedAt: new Date().toISOString(),
      };
      await persistSubscriptions(
        nextState,
        `Renouvellement automatique ${nextAuto ? 'activé' : 'désactivé'} pour ${spec.shortName}`
      );
    },
    [getModuleRecord, persistSubscriptions, subscriptionsState]
  );

  const suspendModule = useCallback(
    async (moduleId: ErpModuleId) => {
      const existing = getModuleRecord(moduleId);
      const spec = MODULE_BY_ID[moduleId];
      const nextModules: Record<ErpModuleId, ModuleSubscriptionRecord> = {
        ...subscriptionsState.modules,
        [moduleId]: {
          ...existing,
          status: 'inactive',
          autoRenew: false,
        },
      };
      const activeAfter = MODULES_CATALOG.filter((m) =>
        isModuleEntitled(nextModules[m.id])
      ).length;

      const nextState: ErpSubscriptionsState = {
        ...subscriptionsState,
        planLabel:
          activeAfter === MODULES_CATALOG.length
            ? 'Pack Officine Intégrale'
            : `Officine Modulaire (${activeAfter}/${MODULES_CATALOG.length})`,
        modules: nextModules,
        updatedAt: new Date().toISOString(),
      };
      await persistSubscriptions(
        nextState,
        `Suspension / Désabonnement du module : ${spec.name}`
      );
    },
    [getModuleRecord, persistSubscriptions, subscriptionsState]
  );

  const { activeModuleCount, trialModuleCount, monthlyEquivalentUSD } = useMemo(() => {
    let active = 0;
    let trial = 0;
    let monthlySum = 0;

    for (const mod of MODULES_CATALOG) {
      const rec = getModuleRecord(mod.id);
      const st = computeEffectiveStatus(rec);
      if (st === 'active') {
        active += 1;
        monthlySum +=
          rec.billingCycle === 'annual' ? Number((mod.annualPriceUSD / 12).toFixed(2)) : mod.monthlyPriceUSD;
      } else if (st === 'trial') {
        trial += 1;
      }
    }

    return {
      activeModuleCount: active,
      trialModuleCount: trial,
      monthlyEquivalentUSD: Number(monthlySum.toFixed(2)),
    };
  }, [getModuleRecord]);

  return (
    <ModuleContext.Provider
      value={{
        subscriptionsState,
        activeModuleCount,
        trialModuleCount,
        monthlyEquivalentUSD,
        isModuleUnlocked,
        isTabUnlocked,
        getModuleRecord,
        getModuleStatus,
        startModuleTrial,
        activateAllTrials,
        subscribeToModules,
        toggleAutoRenew,
        suspendModule,
      }}
    >
      {children}
    </ModuleContext.Provider>
  );
}

export function useModules(): ModuleContextValue {
  const ctx = useContext(ModuleContext);
  if (!ctx) {
    throw new Error('useModules doit être utilisé dans un ModuleProvider.');
  }
  return ctx;
}
