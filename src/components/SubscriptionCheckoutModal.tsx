import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  KeyRound,
  Landmark,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import Modal from '../Modal';
import { useAuth } from '../AuthContext';
import { useModules } from '../ModuleContext';
import { useToast } from '../ToastContext';
import { formatReadableError } from '../firestoreUtils';
import {
  buildSubscriptionInvoiceReportPayload,
  FULL_PACK_BUNDLE_DISCOUNT,
  getPaymentMethodLabel,
  MODULE_BY_ID,
  MODULES_CATALOG,
  type BillingCycle,
  type ErpModuleId,
  type PaymentMethodSub,
  type SubscriptionInvoiceRecord,
} from '../lib/modulesCatalog';
import ReportExportMenu from './ReportExportMenu';

interface SubscriptionCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  moduleIds: ErpModuleId[];
  initialCycle?: BillingCycle;
  exchangeRate?: number;
  onActivated?: (invoice: SubscriptionInvoiceRecord) => void;
}

const PAYMENT_OPTIONS: {
  id: PaymentMethodSub;
  label: string;
  hint: string;
  placeholder: string;
  icon: any;
}[] = [
  {
    id: 'MPESA',
    label: 'M-Pesa Vodacom',
    hint: 'Paiement instantané par téléphone RDC',
    placeholder: '+243 81 ... ...',
    icon: Smartphone,
  },
  {
    id: 'AIRTEL_MONEY',
    label: 'Airtel Money',
    hint: 'Validation USSD Airtel',
    placeholder: '+243 99 ... ...',
    icon: Smartphone,
  },
  {
    id: 'ORANGE_MONEY',
    label: 'Orange Money',
    hint: 'Portefeuille mobile Orange RDC',
    placeholder: '+243 89 ... ...',
    icon: Smartphone,
  },
  {
    id: 'CARTE_BANCAIRE',
    label: 'Carte Bancaire',
    hint: 'Visa / Mastercard internationale',
    placeholder: '4 derniers chiffres (ex: 4821)',
    icon: CreditCard,
  },
  {
    id: 'VIREMENT',
    label: 'Virement / Chèque',
    hint: 'Référence bordereau bancaire',
    placeholder: 'Réf. virement (ex: VIR-2026-88)',
    icon: Landmark,
  },
  {
    id: 'CLE_LICENCE',
    label: 'Clé de Licence',
    hint: 'Code prépayé fourni par le support',
    placeholder: 'Ex: SHK-MOD-2026-PRO',
    icon: KeyRound,
  },
];

export default function SubscriptionCheckoutModal({
  isOpen,
  onClose,
  moduleIds,
  initialCycle = 'monthly',
  exchangeRate = 2230,
  onActivated,
}: SubscriptionCheckoutModalProps) {
  const { currentUser } = useAuth();
  const { subscribeToModules } = useModules();
  const { showToast } = useToast();

  const [billingCycle, setBillingCycle] = useState<BillingCycle>(initialCycle);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodSub>('MPESA');
  const [paymentAccount, setPaymentAccount] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdInvoice, setCreatedInvoice] = useState<SubscriptionInvoiceRecord | null>(null);

  useEffect(() => {
    if (isOpen) {
      setBillingCycle(initialCycle);
      setCreatedInvoice(null);
      setPaymentAccount('');
      setIsSubmitting(false);
    }
  }, [isOpen, initialCycle]);

  const validModules = moduleIds.map((id) => MODULE_BY_ID[id]).filter(Boolean);
  const isFullPack = validModules.length === MODULES_CATALOG.length;

  const subtotalUSD = validModules.reduce(
    (sum, mod) => sum + (billingCycle === 'annual' ? mod.annualPriceUSD : mod.monthlyPriceUSD),
    0
  );
  const discountUSD = isFullPack
    ? Number((subtotalUSD * FULL_PACK_BUNDLE_DISCOUNT).toFixed(2))
    : 0;
  const totalUSD = Number(Math.max(0, subtotalUSD - discountUSD).toFixed(2));
  const totalCDF = Math.round(totalUSD * exchangeRate);

  const activePaymentMeta =
    PAYMENT_OPTIONS.find((p) => p.id === paymentMethod) || PAYMENT_OPTIONS[0];

  const handleConfirm = async () => {
    if (validModules.length === 0 || isSubmitting) return;
    if (paymentMethod === 'CLE_LICENCE' && paymentAccount.trim().length < 6) {
      showToast('Veuillez saisir une clé de licence valide (au moins 6 caractères).', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const invoice = await subscribeToModules({
        moduleIds: validModules.map((m) => m.id),
        billingCycle,
        paymentMethod,
        paymentAccount: paymentAccount.trim() || `${getPaymentMethodLabel(paymentMethod)} Confirmé`,
        exchangeRate,
        applyFullPackDiscount: isFullPack,
      });

      setCreatedInvoice(invoice);
      showToast(
        `${validModules.length} module(s) activé(s) avec succès · Facture ${invoice.invoiceNumber}`,
        'success'
      );
      onActivated?.(invoice);
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={
        createdInvoice
          ? `Abonnement Activé — ${createdInvoice.invoiceNumber}`
          : `Souscription & Activation (${validModules.length} module${validModules.length > 1 ? 's' : ''})`
      }
      maxWidth="max-w-3xl"
    >
      {createdInvoice ? (
        <div className="space-y-5 text-xs">
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 sm:p-5 flex items-start gap-3.5">
            <CheckCircle2 size={24} className="text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <h3 className="text-sm font-bold text-white">
                Vos modules sont immédiatement débloqués et opérationnels
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Facture <span className="font-mono font-bold text-emerald-300">{createdInvoice.invoiceNumber}</span>{' '}
                réglée via {getPaymentMethodLabel(createdInvoice.paymentMethod)} · Valable jusqu’au{' '}
                <strong className="text-white">
                  {new Date(createdInvoice.periodEnd).toLocaleDateString('fr-FR')}
                </strong>
                .
              </p>
            </div>
          </div>

          <div className="bg-[#080d1a] border border-slate-800 rounded-2xl p-4 space-y-2.5 tabular-nums">
            <div className="flex items-center justify-between text-slate-400">
              <span>Modules activés ({createdInvoice.moduleNames.length})</span>
              <span className="font-semibold text-white text-right">
                {createdInvoice.moduleNames.join(', ')}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Cycle de facturation</span>
              <span className="font-semibold text-slate-200">
                {createdInvoice.billingCycle === 'annual' ? 'Annuel (12 mois · -20%)' : 'Mensuel (30 jours)'}
              </span>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-800">
              <span className="font-bold text-slate-200">Montant Réglé</span>
              <span className="font-mono font-extrabold text-sm text-emerald-400">
                $ {createdInvoice.totalUSD.toFixed(2)} ({createdInvoice.totalCDF.toLocaleString()} CDF)
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 pt-2 border-t border-slate-800">
            <ReportExportMenu
              label="Reçu (PDF / Word / Excel)"
              buildReport={() =>
                buildSubscriptionInvoiceReportPayload(createdInvoice, {
                  siteName: currentUser?.siteName || 'Pharmacie Centrale',
                  operator: currentUser?.displayName || currentUser?.email || 'Administrateur',
                  exchangeRate,
                })
              }
            />
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer"
            >
              Terminer &amp; Utiliser l’Application
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-5 text-xs">
          {/* Cycle Selector */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#080d1a] border border-slate-800 rounded-2xl p-3.5">
            <div>
              <div className="font-bold text-white text-xs">Durée de l’abonnement</div>
              <div className="text-[11px] text-slate-400">
                L’abonnement annuel applique automatiquement 20% de remise sur chaque module.
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0c1222] border border-slate-800 rounded-xl shrink-0">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  billingCycle === 'monthly'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Mensuel (30j)
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  billingCycle === 'annual'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Annuel (-20%)
              </button>
            </div>
          </div>

          {/* Selected Modules Summary */}
          <div className="bg-[#080d1a] border border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-2.5 bg-[#11192b] border-b border-slate-800 flex items-center justify-between">
              <span className="font-bold text-slate-200">
                Modules sélectionnés ({validModules.length})
              </span>
              {isFullPack && (
                <span className="text-[11px] font-bold text-emerald-400">
                  Remise Pack Officine Intégrale (-25%) appliquée
                </span>
              )}
            </div>
            <div className="divide-y divide-slate-800/70 max-h-48 overflow-y-auto tabular-nums">
              {validModules.map((mod) => {
                const price = billingCycle === 'annual' ? mod.annualPriceUSD : mod.monthlyPriceUSD;
                return (
                  <div
                    key={mod.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">{mod.name}</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {mod.category} · 3 postes inclus
                      </div>
                    </div>
                    <div className="font-mono font-bold text-slate-200 whitespace-nowrap shrink-0">
                      $ {price.toFixed(2)}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="px-4 py-3 border-t border-slate-800 bg-[#0c1222] space-y-1 tabular-nums">
              {discountUSD > 0 && (
                <div className="flex justify-between text-[11px] text-emerald-400 font-semibold">
                  <span>Remise Pack Intégral (25%)</span>
                  <span className="font-mono">- $ {discountUSD.toFixed(2)}</span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1">
                <span className="font-bold text-white text-xs">
                  Total à régler ({billingCycle === 'annual' ? '12 mois' : '1 mois'})
                </span>
                <div className="text-right font-mono">
                  <div className="text-base font-extrabold text-emerald-400">
                    $ {totalUSD.toFixed(2)} USD
                  </div>
                  <div className="text-[11px] text-slate-400">
                    ≈ {totalCDF.toLocaleString()} CDF (Taux 1$ = {exchangeRate.toLocaleString()} FC)
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Payment Method */}
          <div className="space-y-2.5">
            <label className="block font-bold text-slate-200 text-xs">
              Moyen de règlement / Activation
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {PAYMENT_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = opt.id === paymentMethod;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaymentMethod(opt.id)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2.5 ${
                      active
                        ? 'bg-blue-600/15 border-blue-500 text-white'
                        : 'bg-[#080d1a] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <Icon
                      size={16}
                      className={`shrink-0 mt-0.5 ${active ? 'text-blue-400' : 'text-slate-400'}`}
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-xs truncate">{opt.label}</div>
                      <div className="text-[10px] text-slate-400 truncate">{opt.hint}</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                {paymentMethod === 'CLE_LICENCE'
                  ? 'Saisir votre Clé de Licence'
                  : 'Numéro Mobile Money ou Référence de Transaction (optionnel)'}
              </label>
              <input
                type="text"
                value={paymentAccount}
                onChange={(e) => setPaymentAccount(e.target.value)}
                placeholder={activePaymentMeta.placeholder}
                className="w-full min-h-[42px] bg-[#080d1a] border border-slate-800 rounded-xl px-3.5 py-2 text-xs font-mono text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex flex-col-reverse sm:flex-row justify-between items-stretch sm:items-center gap-2.5 pt-3 border-t border-slate-800">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
              <span>Activation immédiate &amp; facture officielle générée</span>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <X size={14} /> Annuler
              </button>
              <button
                type="button"
                disabled={isSubmitting || validModules.length === 0}
                onClick={handleConfirm}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw size={14} className="animate-spin" />
                    <span>Validation en cours...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={15} />
                    <span>Confirmer &amp; Activer ($ {totalUSD.toFixed(2)})</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
