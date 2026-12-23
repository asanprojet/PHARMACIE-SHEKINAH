import { useState, useMemo, useEffect } from 'react';
import { useAuth } from './AuthContext';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Store,
  Lock,
  User,
  ArrowRight,
  CheckCircle,
  Cpu,
  Wifi,
  AlertCircle,
  Database,
  Palette,
  Check,
  KeyRound,
} from 'lucide-react';
import { getEngineDisplayLabel, getErpDbConfig } from './lib/erpDb';
import { useTheme, THEME_OPTIONS } from './ThemeContext';

export default function Login() {
  const { loginWithGoogle, loginAsRole, bootstrapAdmin, loading } = useAuth();
  const { theme, setTheme, themeMeta } = useTheme();
  const navigate = useNavigate();
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);

  const [requiresSetup, setRequiresSetup] = useState<boolean | null>(null);
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [selectedRole, setSelectedRole] = useState('super_admin');
  const [errorMsg, setErrorMsg] = useState('');
  const [showRecoveryHint, setShowRecoveryHint] = useState(false);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState(false);

  const dbConfig = useMemo(() => getErpDbConfig(), []);
  const engineLabel = useMemo(() => getEngineDisplayLabel(dbConfig.activeEngine), [dbConfig.activeEngine]);
  const isFirestorePrimary = dbConfig.activeEngine === 'firestore_hybrid';

  useEffect(() => {
    let active = true;
    fetch('/api/auth/bootstrap-status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && typeof data.requiresSetup === 'boolean') {
          setRequiresSetup(data.requiresSetup);
          setEnvPasscodeConfigured(Boolean(data.envPasscodeConfigured));
        } else if (active) {
          setRequiresSetup(false);
        }
      })
      .catch(() => {
        if (active) setRequiresSetup(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const [roles, setRoles] = useState([
    { id: 'super_admin', label: 'Super Admin / Architecte', desc: 'Accès système intégral et supervision' },
    { id: 'pharmacist', label: 'Pharmacien Titulaire', desc: 'Validation ordonnances et délivrance' },
    { id: 'cashier', label: 'Caissier Comptoir', desc: 'Point de vente POS et encaissement' },
    { id: 'stock_manager', label: 'Gestionnaire Stock', desc: 'Approvisionnements et dépôts' },
    { id: 'accountant', label: 'Comptable / Auditeur', desc: 'Journaux comptables et bilans' },
  ]);

  const [licenseSummary, setLicenseSummary] = useState<{
    organizationName: string;
    planName: string;
    status: string;
    validUntil: string;
    daysRemaining: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/public-roles')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.roles) && data.roles.length > 0) {
          setRoles(
            data.roles.map((r: any) => ({
              id: String(r.id),
              label: String(r.name),
              desc: String(r.description || ''),
            }))
          );
        }
      })
      .catch(() => {
        // Keep default fallback list
      });
    fetch('/api/auth/public-license-summary')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.license) {
          setLicenseSummary(data.license);
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      active = false;
    };
  }, []);

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    try {
      await loginWithGoogle(selectedRole);
      navigate('/');
    } catch (err: any) {
      const msg = err?.message || 'Connexion Google interrompue.';
      if (msg.includes('popup-blocked')) {
        setErrorMsg('Le navigateur a bloqué la fenêtre Google. Veuillez autoriser les popups pour ce site.');
      } else if (msg.includes('popup-closed-by-user')) {
        setErrorMsg('Fenêtre de connexion fermée avant la validation.');
      } else {
        setErrorMsg(`Erreur d'authentification Google : ${msg}`);
      }
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (setupPassword.trim().length < 6) {
      setErrorMsg('Le mot de passe administrateur doit contenir au moins 6 caractères.');
      return;
    }
    if (setupPassword.trim() !== setupConfirm.trim()) {
      setErrorMsg('Les deux mots de passe ne correspondent pas.');
      return;
    }

    try {
      await bootstrapAdmin(setupPassword.trim());
      navigate('/');
    } catch (err: any) {
      setErrorMsg(err?.message || "Impossible d'activer le compte administrateur.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!username.trim() || !password.trim()) {
      setErrorMsg('Veuillez renseigner votre identifiant et votre mot de passe.');
      return;
    }

    try {
      await loginAsRole(
        selectedRole,
        username.trim().toLowerCase() === 'admin' ? 'Architecte Système' : username.trim(),
        username.trim(),
        password.trim()
      );
      navigate('/');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Identifiant ou mot de passe incorrect.');
    }
  };

  const handleQuickSelect = (roleId: string) => {
    setSelectedRole(roleId);
    setPassword('');
    if (roleId === 'super_admin') {
      setUsername('admin');
    } else if (roleId === 'pharmacist') {
      setUsername('dr.mwamba');
    } else if (roleId === 'cashier') {
      setUsername('caisse1');
    } else if (roleId === 'stock_manager') {
      setUsername('gestionnaire.stock');
    } else if (roleId === 'accountant') {
      setUsername('comptable');
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[#070b14] text-slate-100 flex flex-col justify-between font-sans select-none overflow-x-hidden">
      {/* Top Banner System Status */}
      <header className="min-h-[56px] border-b border-slate-800/80 px-4 sm:px-6 py-2 flex items-center justify-between gap-3 bg-[#090d18]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold shrink-0">
            <Store size={18} />
          </div>
          <span className="font-extrabold text-sm tracking-tight text-white truncate">
            SHEKINAH PHARMA
          </span>
          <span className="hidden min-[400px]:inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400 border border-blue-500/30 whitespace-nowrap shrink-0">
            ERP V2.4 · PROD
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <div className="hidden md:flex items-center gap-2.5 text-xs font-mono shrink-0">
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-emerald-500/10 border border-emerald-500/20 rounded-md text-emerald-400 whitespace-nowrap">
              <Wifi size={13} />
              <span>
                {engineLabel} ·{' '}
                {isFirestorePrimary
                  ? 'Cloud Direct'
                  : dbConfig.firebaseInterSiteSyncEnabled
                  ? 'Sync En Ligne Active'
                  : 'Mode 100% Local'}
              </span>
            </div>
            <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 bg-slate-900 border border-slate-800 rounded-md text-slate-400 whitespace-nowrap">
              <Cpu size={13} className="text-blue-400" />
              <span>Chiffrement Scrypt &amp; HMAC</span>
            </div>
          </div>

          <div className="md:hidden text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-1 rounded-md truncate max-w-[120px]">
            {engineLabel}
          </div>

          {/* Sélecteur de Mode Couleur */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setThemeMenuOpen((prev) => !prev)}
              aria-label="Changer le mode couleur"
              className="min-h-[36px] flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-bold text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Palette size={14} className="text-blue-400 shrink-0" />
              <span className="hidden sm:inline">{themeMeta.shortName}</span>
            </button>

            {themeMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setThemeMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-64 bg-[#0c1222] border border-slate-800 rounded-xl shadow-2xl p-2 z-50 space-y-1">
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Mode Couleur &amp; Texte
                  </div>
                  {THEME_OPTIONS.map((opt) => {
                    const selected = opt.id === theme;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setTheme(opt.id);
                          setThemeMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                          selected
                            ? 'bg-blue-600 text-white font-bold'
                            : 'text-slate-200 hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-7 h-7 rounded-lg border flex items-center justify-center text-[10px] font-extrabold shrink-0"
                            style={{
                              backgroundColor: opt.preview.card,
                              borderColor: opt.preview.border,
                              color: opt.preview.textPrimary,
                            }}
                          >
                            Aa
                          </span>
                          <div className="min-w-0">
                            <div className="truncate">{opt.name}</div>
                            <div className={`text-[10px] truncate ${selected ? 'text-blue-100' : 'text-slate-400'}`}>
                              {opt.isLight ? 'Fond clair · Texte foncé' : 'Fond sombre · Texte clair'}
                            </div>
                          </div>
                        </div>
                        {selected && <Check size={14} className="shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Login Box */}
      <div className="flex-1 flex items-center justify-center px-3 py-5 sm:p-6">
        <div className="w-full max-w-md bg-[#0c1222] border border-slate-800/90 rounded-2xl shadow-2xl p-5 sm:p-7 relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-blue-600 via-emerald-500 to-blue-600"></div>

          <div className="text-center mb-5">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-blue-600/10 border border-blue-500/30 text-blue-400 mx-auto flex items-center justify-center mb-3">
              {requiresSetup ? <KeyRound size={26} /> : <ShieldCheck size={26} />}
            </div>
            <h1 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
              {requiresSetup
                ? 'Initialisation Sécurisée SHEKINAH PHARMA'
                : 'Connexion Sécurisée SHEKINAH PHARMA'}
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Moteur actif : <strong className="text-emerald-400">{engineLabel}</strong>
            </p>
          </div>

          {licenseSummary &&
            (licenseSummary.status === 'expired' ||
              licenseSummary.status === 'suspended' ||
              licenseSummary.daysRemaining <= 14) && (
              <div
                className={`mb-4 p-3 rounded-xl border text-[11px] flex items-start gap-2 ${
                  licenseSummary.status === 'expired' || licenseSummary.status === 'suspended'
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                }`}
              >
                <KeyRound size={15} className="shrink-0 mt-0.5" />
                <span>
                  {licenseSummary.status === 'expired'
                    ? `La licence de ${licenseSummary.organizationName} est expirée. Connectez-vous en administrateur pour la renouveler.`
                    : licenseSummary.status === 'suspended'
                    ? `La licence de ${licenseSummary.organizationName} est suspendue.`
                    : `Licence ${licenseSummary.planName} : expiration dans ${licenseSummary.daysRemaining} jour(s).`}
                </span>
              </div>
            )}

          {isFirestorePrimary && (
            <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px] flex items-start gap-2">
              <Database size={15} className="shrink-0 mt-0.5 text-amber-400" />
              <span>
                Google Cloud Firestore est sélectionné comme moteur principal : utilisez « Se connecter avec Google » pour la synchro Cloud directe, ou ouvrez une session locale et basculez vers PostgreSQL / SQLite dans Paramètres.
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="mb-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {requiresSetup ? (
            <form onSubmit={handleBootstrapSubmit} className="space-y-3.5 text-xs">
              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-200 text-[11px]">
                <strong>Premier lancement en production :</strong> définissez le mot de passe principal du compte <span className="font-mono font-bold">admin</span>. Il sera chiffré côté serveur.
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Mot de Passe Administrateur (min. 6 caractères)
                </label>
                <div className="relative flex items-center">
                  <Lock size={16} className="absolute left-3.5 text-slate-500" />
                  <input
                    type="password"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Choisissez un mot de passe fort"
                    className="w-full min-h-[42px] bg-[#090d18] border border-slate-800 rounded-xl pl-10 pr-3.5 py-2 text-slate-100 placeholder-slate-600 focus:border-blue-500 focus:outline-none font-mono"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">
                  Confirmer le Mot de Passe
                </label>
                <div className="relative flex items-center">
                  <Lock size={16} className="absolute left-3.5 text-slate-500" />
                  <input
                    type="password"
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    placeholder="Répétez le mot de passe"
                    className="w-full min-h-[42px] bg-[#090d18] border border-slate-800 rounded-xl pl-10 pr-3.5 py-2 text-slate-100 placeholder-slate-600 focus:border-blue-500 focus:outline-none font-mono"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition-all shadow-lg shadow-emerald-600/30 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {loading ? (
                  <span>Activation sécurisée...</span>
                ) : (
                  <>
                    <span>Activer l&apos;ERP et Ouvrir la Session Admin</span>
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>
          ) : (
            <>
              {/* Role Switcher */}
              <div className="mb-4 text-xs">
                <label className="block text-slate-300 font-semibold mb-1.5">
                  Rôle & Profil de Session ERP
                </label>
                <select
                  value={selectedRole}
                  onChange={(e) => handleQuickSelect(e.target.value)}
                  className="w-full min-h-[42px] bg-[#090d18] border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none cursor-pointer"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label} — {r.desc}
                    </option>
                  ))}
                </select>
              </div>

              {/* Local Workstation Login Form */}
              <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    Identifiant Utilisateur (Poste Local)
                  </label>
                  <div className="relative flex items-center">
                    <User size={16} className="absolute left-3.5 text-slate-500" />
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="admin ou identifiant collaborateur..."
                      autoComplete="username"
                      className="w-full min-h-[42px] bg-[#090d18] border border-slate-800 rounded-xl pl-10 pr-3.5 py-2 text-slate-100 placeholder-slate-600 focus:border-blue-500 focus:outline-none font-mono"
                      required
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center gap-2 mb-1">
                    <label className="text-slate-300 font-semibold">
                      Mot de Passe
                    </label>
                    <span className="text-[10px] text-slate-500">Vérification serveur sécurisée</span>
                  </div>
                  <div className="relative flex items-center">
                    <Lock size={16} className="absolute left-3.5 text-slate-500" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Entrez votre mot de passe"
                      autoComplete="current-password"
                      className="w-full min-h-[42px] bg-[#090d18] border border-slate-800 rounded-xl pl-10 pr-3.5 py-2 text-slate-100 placeholder-slate-600 focus:border-blue-500 focus:outline-none font-mono"
                      required
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full min-h-[44px] py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl transition-all shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {loading ? (
                    <span>Vérification sécurisée...</span>
                  ) : (
                    <>
                      <span>Ouvrir la Session Poste Local</span>
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => setShowRecoveryHint((prev) => !prev)}
                    className="text-[11px] text-blue-400 hover:text-blue-300 underline underline-offset-2 cursor-pointer"
                  >
                    Mot de passe oublié ?
                  </button>
                </div>

                {showRecoveryHint && (
                  <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-700 text-[11px] text-slate-300 leading-relaxed space-y-1.5">
                    <div className="font-bold text-white">Récupération d&apos;accès Administrateur :</div>
                    <p>
                      1. Connectez-vous immédiatement via le bouton <strong>Se connecter avec Google (Cloud)</strong> ci-dessous.
                    </p>
                    {envPasscodeConfigured ? (
                      <p>
                        2. Un mot de passe serveur (<span className="font-mono text-amber-300">ERP_ADMIN_PASSCODE</span>) est actif dans les <strong>Secrets</strong> de la plateforme : modifiez-le dans le panneau Secrets pour changer le mot de passe <span className="font-mono text-blue-300">admin</span>.
                      </p>
                    ) : (
                      <p>
                        2. Une fois connecté avec Google, modifiez le mot de passe du compte <span className="font-mono text-blue-300">admin</span> dans <strong>Paramètres &rarr; Utilisateurs &amp; Accès</strong>.
                      </p>
                    )}
                  </div>
                )}
              </form>
            </>
          )}

          <div className="relative flex items-center justify-center my-4">
            <div className="border-t border-slate-800 w-full"></div>
            <span className="bg-[#0c1222] px-2.5 text-[10px] font-bold text-slate-500 uppercase tracking-wider shrink-0 text-center">
              Admin / Architecte · Google Cloud
            </span>
            <div className="border-t border-slate-800 w-full"></div>
          </div>

          {/* Restricted Google Sign-In CTA for Admin / Architecte & Inter-Site Cloud Sync */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full min-h-[44px] py-2.5 px-3 bg-white hover:bg-slate-100 text-slate-900 font-extrabold text-xs rounded-xl transition-all shadow-lg flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span className="truncate">Google (Admin / Architecte uniquement)</span>
          </button>
          <p className="text-[10px] text-slate-400 text-center mt-2">
            Les autres utilisateurs se connectent uniquement avec leur compte local ci-dessus.
          </p>

          {/* Quick-Access Role Badges */}
          {!requiresSetup && (
            <div className="mt-5 pt-4 border-t border-slate-800/80">
              <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2 text-center">
                PRÉSÉLECTION RAPIDE DU RÔLE
              </span>
              <div className="grid grid-cols-1 min-[360px]:grid-cols-3 gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => handleQuickSelect('super_admin')}
                  className={`min-h-[38px] py-1.5 px-2 rounded-lg border text-center transition-colors cursor-pointer ${
                    selectedRole === 'super_admin'
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300 font-bold'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Super Admin
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSelect('pharmacist')}
                  className={`min-h-[38px] py-1.5 px-2 rounded-lg border text-center transition-colors cursor-pointer ${
                    selectedRole === 'pharmacist'
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300 font-bold'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Pharmacien
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSelect('cashier')}
                  className={`min-h-[38px] py-1.5 px-2 rounded-lg border text-center transition-colors cursor-pointer ${
                    selectedRole === 'cashier'
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300 font-bold'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Caissier POS
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer System Disclaimer */}
      <footer className="py-2.5 px-4 sm:px-6 border-t border-slate-800/60 bg-[#090d18] flex flex-col sm:flex-row items-center justify-between gap-1 text-[11px] text-slate-500 text-center sm:text-left pb-safe">
        <div>SHEKINAH PHARMA Enterprise · Conforme BPF &amp; Sécurité Médicale</div>
        <div className="font-mono text-emerald-400 flex items-center gap-1.5">
          <CheckCircle size={12} /> Système Opérationnel en Production
        </div>
      </footer>
    </div>
  );
}
