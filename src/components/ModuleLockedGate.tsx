import { useState } from 'react';
import { ArrowRight, Check, CreditCard, Lock, Sparkles } from 'lucide-react';
import { useModules } from '../ModuleContext';
import { useToast } from '../ToastContext';
import { formatReadableError } from '../firestoreUtils';
import { MODULE_BY_ID, type ErpModuleId } from '../lib/modulesCatalog';
import SubscriptionCheckoutModal from './SubscriptionCheckoutModal';

interface ModuleLockedGateProps {
  moduleId: ErpModuleId;
  exchangeRate: number;
  onGoToModules: () => void;
}

export default function ModuleLockedGate({
  moduleId,
  exchangeRate,
  onGoToModules,
}: ModuleLockedGateProps) {
  const { getModuleRecord, getModuleStatus, startModuleTrial } = useModules();
  const { showToast } = useToast();

  const spec = MODULE_BY_ID[moduleId];
  const record = getModuleRecord(moduleId);
  const status = getModuleStatus(moduleId);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [startingTrial, setStartingTrial] = useState(false);

  const canStartTrial = !record.trialUsed || status === 'inactive';

  const handleStartTrial = async () => {
    setStartingTrial(true);
    try {
      await startModuleTrial(moduleId);
      showToast(`Essai gratuit de 14 jours activé pour « ${spec.shortName} ».`, 'success');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setStartingTrial(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-10 bg-[#070b14] text-slate-100 min-h-full flex items-center justify-center">
      <div className="w-full max-w-3xl bg-[#0c1222] border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-800">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
              <Lock size={22} />
            </div>
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-medium text-slate-400">
                {spec.category} · Module {status === 'expired' ? 'abonnement expiré' : 'non souscrit'}
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                {spec.name}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {spec.description}
              </p>
            </div>
          </div>

          <div className="sm:text-right shrink-0 tabular-nums">
            <div className="text-xs text-slate-400">Abonnement mensuel</div>
            <div className="text-2xl font-mono font-extrabold text-white">
              $ {spec.monthlyPriceUSD}
              <span className="text-xs font-sans font-normal text-slate-400"> /mois</span>
            </div>
            <div className="text-[11px] font-mono text-emerald-400">
              ou $ {spec.annualPriceUSD}/an (-20%)
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Fonctionnalités incluses dans ce module
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {spec.features.map((feat, i) => (
              <div
                key={i}
                className="flex items-start gap-2.5 p-3 rounded-xl bg-[#080d1a] border border-slate-800 text-xs text-slate-200"
              >
                <Check size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                <span>{feat}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={onGoToModules}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <span>Comparer tous les Modules &amp; Packs</span>
            <ArrowRight size={14} />
          </button>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            {canStartTrial && (
              <button
                type="button"
                disabled={startingTrial}
                onClick={handleStartTrial}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600/15 border border-blue-500/40 hover:bg-blue-600/25 text-blue-300 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Sparkles size={15} />
                <span>{startingTrial ? 'Activation...' : 'Essai Gratuit 14 Jours'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm whitespace-nowrap"
            >
              <CreditCard size={15} />
              <span>
                {status === 'expired' ? 'Renouveler ce Module' : 'Souscrire & Débloquer'} ($
                {spec.monthlyPriceUSD}/mois)
              </span>
            </button>
          </div>
        </div>
      </div>

      <SubscriptionCheckoutModal
        isOpen={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        moduleIds={[moduleId]}
        exchangeRate={exchangeRate}
      />
    </div>
  );
}
