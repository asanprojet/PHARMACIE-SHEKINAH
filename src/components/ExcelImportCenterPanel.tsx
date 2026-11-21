import { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Download,
  Upload,
  Package,
  Clock,
  Building2,
  Users,
  FileCheck,
  CreditCard,
  Truck,
  Receipt,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Layers,
} from 'lucide-react';
import { useAuth } from '../AuthContext';
import { useToast } from '../ToastContext';
import { formatReadableError } from '../firestoreUtils';
import {
  commitImportedRows,
  downloadAllExcelTemplatesWorkbook,
  downloadExcelTemplate,
  IMPORT_ENTITY_ORDER,
  IMPORT_ENTITY_SPECS,
  parseGlobalExcelWorkbook,
  type GlobalWorkbookSheetResult,
  type ImportEntityType,
} from '../lib/excelImport';
import ExcelImportModal from './ExcelImportModal';

interface ExcelImportCenterPanelProps {
  counts: Partial<Record<ImportEntityType, number>>;
  exchangeRate: number;
}

const ENTITY_ICONS: Record<ImportEntityType, any> = {
  inventory: Package,
  lots: Clock,
  suppliers: Building2,
  patients: Users,
  prescriptions: FileCheck,
  credits: CreditCard,
  procurement: Truck,
  sales: Receipt,
};

export default function ExcelImportCenterPanel({ counts, exchangeRate }: ExcelImportCenterPanelProps) {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [singleModalEntity, setSingleModalEntity] = useState<ImportEntityType | null>(null);

  // Global multi-sheet workbook import state
  const globalInputRef = useRef<HTMLInputElement | null>(null);
  const [globalFile, setGlobalFile] = useState<File | null>(null);
  const [globalSheets, setGlobalSheets] = useState<GlobalWorkbookSheetResult[]>([]);
  const [isParsingGlobal, setIsParsingGlobal] = useState(false);
  const [isImportingGlobal, setIsImportingGlobal] = useState(false);
  const [upsertGlobal, setUpsertGlobal] = useState(true);
  const [globalProgress, setGlobalProgress] = useState<{ label: string; done: number; total: number }>({
    label: '',
    done: 0,
    total: 0,
  });

  const handleDownloadGlobal = () => {
    downloadAllExcelTemplatesWorkbook();
    showToast('Classeur Modèle Global (8 feuilles + Instructions) téléchargé (.xlsx).', 'success');
  };

  const handleGlobalFileChosen = async (file: File | null | undefined) => {
    if (!file) return;
    setGlobalFile(file);
    setIsParsingGlobal(true);
    setGlobalSheets([]);
    try {
      const sheets = await parseGlobalExcelWorkbook(file);
      setGlobalSheets(sheets);
      if (sheets.length === 0) {
        showToast('Aucune feuille reconnue dans ce classeur. Utilisez le Modèle Global officiel.', 'error');
      } else {
        const totalValid = sheets.reduce((s, sh) => s + sh.validRows.length, 0);
        showToast(
          `${sheets.length} feuille(s) détectée(s) avec ${totalValid} ligne(s) valide(s).`,
          totalValid > 0 ? 'success' : 'info'
        );
      }
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setIsParsingGlobal(false);
    }
  };

  const toggleSheetSelection = (entityType: ImportEntityType) => {
    setGlobalSheets((prev) =>
      prev.map((sh) => (sh.entityType === entityType ? { ...sh, selected: !sh.selected } : sh))
    );
  };

  const totalSelectedRows = globalSheets
    .filter((sh) => sh.selected)
    .reduce((sum, sh) => sum + sh.validRows.length, 0);

  const handleCommitGlobal = async () => {
    const selectedSheets = globalSheets.filter((sh) => sh.selected && sh.validRows.length > 0);
    if (selectedSheets.length === 0 || isImportingGlobal) return;

    setIsImportingGlobal(true);
    const grandTotal = selectedSheets.reduce((s, sh) => s + sh.validRows.length, 0);
    let processedBefore = 0;
    let totalCreated = 0;
    let totalUpdated = 0;

    try {
      const operator = currentUser?.displayName || currentUser?.email || 'Administrateur';
      for (const sh of selectedSheets) {
        const summary = await commitImportedRows({
          siteId,
          entityType: sh.entityType,
          rows: sh.validRows,
          exchangeRate,
          operator,
          upsertByCode: upsertGlobal,
          onProgress: (done) => {
            setGlobalProgress({
              label: sh.spec.shortLabel,
              done: processedBefore + done,
              total: grandTotal,
            });
          },
        });
        processedBefore += sh.validRows.length;
        totalCreated += summary.createdCount;
        totalUpdated += summary.updatedCount;
      }

      showToast(
        `Importation globale terminée : ${totalCreated} créées, ${totalUpdated} mises à jour sur ${selectedSheets.length} table(s).`,
        'success'
      );
      setGlobalFile(null);
      setGlobalSheets([]);
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setIsImportingGlobal(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Banner Classeur Global Multi-Feuilles */}
      <div className="bg-[#0c1222] border border-emerald-500/30 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-emerald-600/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Layers size={22} />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm sm:text-base font-extrabold text-white">
                Modèle Excel Global (Toutes les Données de l’Officine en 1 Classeur)
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                Exportez le classeur complet contenant les <strong>8 feuilles modèles</strong> (Médicaments, Lots,
                Fournisseurs, Patients, Ordonnances, Créances, Achats, Ventes), remplissez-le dans Excel puis
                réimportez-le ici en une seule opération.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadGlobal}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm whitespace-nowrap"
            >
              <Download size={15} />
              <span>Télécharger Modèle Global (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={() => globalInputRef.current?.click()}
              disabled={isParsingGlobal || isImportingGlobal}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm whitespace-nowrap disabled:opacity-50"
            >
              {isParsingGlobal ? (
                <RefreshCw size={15} className="animate-spin" />
              ) : (
                <Upload size={15} />
              )}
              <span>Importer Classeur Global (.xlsx)</span>
            </button>

            <input
              ref={globalInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleGlobalFileChosen(f);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {/* Aperçu Classeur Global Chargé */}
        {globalFile && globalSheets.length > 0 && (
          <div className="bg-[#080d1a] border border-slate-800 rounded-2xl p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800">
              <div className="text-xs">
                <span className="font-bold text-white">Fichier analysé : </span>
                <span className="text-emerald-400 font-mono">{globalFile.name}</span>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={upsertGlobal}
                  onChange={(e) => setUpsertGlobal(e.target.checked)}
                  className="w-4 h-4 rounded text-blue-500 focus:ring-0"
                />
                <span>Mettre à jour les fiches existantes si le code correspond</span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {globalSheets.map((sh) => (
                <label
                  key={sh.entityType}
                  className={`p-3 rounded-xl border text-xs cursor-pointer transition-all flex flex-col gap-1.5 ${
                    sh.selected && sh.validRows.length > 0
                      ? 'bg-blue-600/10 border-blue-500/40'
                      : 'bg-[#0c1222] border-slate-800 opacity-80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={sh.selected}
                        disabled={sh.validRows.length === 0}
                        onChange={() => toggleSheetSelection(sh.entityType)}
                        className="w-4 h-4 rounded text-blue-500 focus:ring-0"
                      />
                      <span className="font-bold text-white truncate">{sh.spec.shortLabel}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] tabular-nums pl-6">
                    <span className="text-emerald-400 font-bold flex items-center gap-1">
                      <CheckCircle2 size={12} /> {sh.validRows.length} valide(s)
                    </span>
                    {sh.errors.length > 0 && (
                      <span className="text-rose-400 font-semibold flex items-center gap-1">
                        <AlertTriangle size={12} /> {sh.errors.length} err.
                      </span>
                    )}
                  </div>
                </label>
              ))}
            </div>

            {isImportingGlobal && globalProgress.total > 0 && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] font-bold text-blue-300 tabular-nums">
                  <span>Importation en cours : {globalProgress.label}</span>
                  <span>
                    {globalProgress.done} / {globalProgress.total}
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-150"
                    style={{ width: `${Math.round((globalProgress.done / globalProgress.total) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                disabled={isImportingGlobal}
                onClick={() => {
                  setGlobalFile(null);
                  setGlobalSheets([]);
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white text-xs font-semibold cursor-pointer"
              >
                Fermer l’aperçu
              </button>
              <button
                type="button"
                disabled={isImportingGlobal || totalSelectedRows === 0}
                onClick={handleCommitGlobal}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
              >
                <Upload size={14} />
                <span>Importer toute la sélection ({totalSelectedRows} ligne(s))</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Grille des 8 Modèles Individuels */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Modèles Excel Individuels par Module ({IMPORT_ENTITY_ORDER.length} tables importables)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {IMPORT_ENTITY_ORDER.map((entityId) => {
            const spec = IMPORT_ENTITY_SPECS[entityId];
            const Icon = ENTITY_ICONS[entityId] || FileSpreadsheet;
            const currentCount = counts[entityId] ?? 0;
            const requiredCols = spec.columns.filter((c) => c.required).map((c) => c.header);

            return (
              <div
                key={entityId}
                className="bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 flex flex-col justify-between gap-4 hover:border-slate-700 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="w-10 h-10 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                      <Icon size={19} />
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-300 tabular-nums">
                      {currentCount} en base
                    </span>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold text-white leading-snug">{spec.label}</h4>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">{spec.description}</p>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Champs requis :
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {requiredCols.map((h) => (
                        <span
                          key={h}
                          className="px-1.5 py-0.5 rounded bg-blue-500/10 border border-blue-500/25 text-blue-300 text-[10px] font-semibold"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => {
                      downloadExcelTemplate(entityId);
                      showToast(`Modèle Excel « ${spec.shortLabel} » téléchargé.`, 'success');
                    }}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download size={13} className="text-emerald-400 shrink-0" />
                    <span>Modèle</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSingleModalEntity(entityId)}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Upload size={13} className="shrink-0" />
                    <span>Importer</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal unitaire si lancé depuis une carte */}
      {singleModalEntity && (
        <ExcelImportModal
          isOpen={Boolean(singleModalEntity)}
          onClose={() => setSingleModalEntity(null)}
          entityType={singleModalEntity}
          exchangeRate={exchangeRate}
        />
      )}
    </div>
  );
}
