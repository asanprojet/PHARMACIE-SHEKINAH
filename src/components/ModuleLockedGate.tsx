import { ArrowRight, Check, KeyRound, Lock, ShieldAlert } from 'lucide-react';
import { useLicense } from '../ModuleContext';
import { getLicenseStatusLabel, MODULE_BY_ID, type ErpModuleId } from '../lib/modulesCatalog';

interface ModuleLockedGateProps {
  moduleId: ErpModuleId;
  onGoToLicense: () => void;
}

export default function ModuleLockedGate({
  moduleId,
  onGoToLicense,
}: ModuleLockedGateProps) {
  const { license, effectiveStatus, isLicenseValid, daysRemaining } = useLicense();
  const spec = MODULE_BY_ID[moduleId];

  const isExpiredOrSuspended = !isLicenseValid;

  return (
    <div className="p-4 sm:p-6 lg:p-10 bg-[#070b14] text-slate-100 min-h-full flex items-center justify-center">
      <div className="w-full max-w-3xl bg-[#0c1222] border border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-800">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${
                isExpiredOrSuspended
                  ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
              }`}
            >
              {isExpiredOrSuspended ? <ShieldAlert size={22} /> : <Lock size={22} />}
            </div>
            <div className="space-y-1 min-w-0">
              <div className="text-xs font-medium text-slate-400">
                {spec.category} ·{' '}
                {isExpiredOrSuspended
                  ? `Licence ${getLicenseStatusLabel(effectiveStatus).toLowerCase()}`
                  : 'Module non inclus dans votre licence'}
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                {spec.name}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {isExpiredOrSuspended
                  ? `La licence de « ${license.organizationName} » (${license.planName}) est actuellement ${getLicenseStatusLabel(
                      effectiveStatus
                    ).toLowerCase()} (échéance : ${new Date(license.validUntil).toLocaleDateString(
                      'fr-FR'
                    )}). Activez une nouvelle clé ou prolongez la licence pour débloquer l’application.`
                  : `Votre licence actuelle « ${license.planName} » (valable encore ${daysRemaining} jour${
                      daysRemaining > 1 ? 's' : ''
                    }) n’inclut pas l’accès à ce module.`}
              </p>
            </div>
          </div>

          <div className="sm:text-right shrink-0 tabular-nums">
            <div className="text-xs text-slate-400">Licence active</div>
            <div className="text-sm font-bold text-white">{license.planName}</div>
            <div
              className={`text-[11px] font-mono ${
                isExpiredOrSuspended ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {isExpiredOrSuspended
                ? getLicenseStatusLabel(effectiveStatus)
                : `Jusqu’au ${new Date(license.validUntil).toLocaleDateString('fr-FR')}`}
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Ce module donne accès à
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {spec.features.map((feat, i) => (
              <div
                key={i}
                className="flex items-start gap-2.5 p-3 rounded-xl bg-[#080d1a] border border-slate-800 text-xs text-slate-200"
              >
                <Check size={15} className="text-blue-400 shrink-0 mt-0.5" />
                <span>{feat}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-between gap-3 pt-2">
          <div className="text-[11px] text-slate-400">
            Toutes vos données enregistrées restent intactes et sécurisées.
          </div>

          <button
            type="button"
            onClick={onGoToLicense}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm whitespace-nowrap"
          >
            <KeyRound size={15} />
            <span>
              {isExpiredOrSuspended
                ? 'Renouveler / Activer la Licence'
                : 'Gérer les Accès de la Licence'}
            </span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
