import { ShieldOff, ArrowLeft, Eye } from 'lucide-react';
import { RBAC_RESOURCE_BY_ID, type RbacResourceId } from '../lib/rbacCatalog';

interface AccessDeniedGateProps {
  resourceId: RbacResourceId;
  roleName: string;
  isSimulating?: boolean;
  onExitSimulation?: () => void;
  onGoHome: () => void;
}

export default function AccessDeniedGate({
  resourceId,
  roleName,
  isSimulating,
  onExitSimulation,
  onGoHome,
}: AccessDeniedGateProps) {
  const meta = RBAC_RESOURCE_BY_ID[resourceId];

  return (
    <div className="p-4 sm:p-8 min-h-full flex items-center justify-center bg-[#070b14] text-slate-100">
      <div className="w-full max-w-lg bg-[#0c1222] border border-rose-500/30 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-xl">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center">
          <ShieldOff size={28} />
        </div>

        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-rose-400">
            Accès Restreint · Contrôle des Rôles (RBAC)
          </div>
          <h1 className="text-xl font-extrabold text-white tracking-tight">
            {meta?.label || 'Module protégé'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Votre rôle actuel (<strong className="text-white">{roleName}</strong>) ne dispose pas de
            l&apos;autorisation <span className="font-mono text-rose-300">Consulter</span> sur ce
            module. Contactez un Super Admin pour accorder cet accès dans la matrice des rôles.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={onGoHome}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft size={15} />
            <span>Retourner à un module autorisé</span>
          </button>

          {isSimulating && onExitSimulation && (
            <button
              type="button"
              onClick={onExitSimulation}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 hover:bg-amber-500/25 text-amber-300 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Eye size={15} />
              <span>Quitter l&apos;aperçu rôle</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
