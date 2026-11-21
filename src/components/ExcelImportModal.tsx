import { useEffect, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  X,
  RefreshCw,
  ArrowRight,
  Info,
} from 'lucide-react';
import Modal from '../Modal';
import { useAuth } from '../AuthContext';
import { useToast } from '../ToastContext';
import { formatReadableError } from '../firestoreUtils';
import {
  commitImportedRows,
  downloadExcelTemplate,
  IMPORT_ENTITY_SPECS,
  parseExcelFileForEntity,
  type ImportEntityType,
  type ParsedImportResult,
} from '../lib/excelImport';

interface ExcelImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  entityType: ImportEntityType;
  availableEntities?: ImportEntityType[];
  exchangeRate?: number;
  onImportSuccess?: () => void;
}

export default function ExcelImportModal({
  isOpen,
  onClose,
  entityType: initialEntityType,
  availableEntities,
  exchangeRate = 2230,
  onImportSuccess,
}: ExcelImportModalProps) {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [selectedEntity, setSelectedEntity] = useState<ImportEntityType>(initialEntityType);
  const [upsertByCode, setUpsertByCode] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsedResult, setParsedResult] = useState<ParsedImportResult | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedEntity(initialEntityType);
      setSelectedFile(null);
      setParsedResult(null);
      setIsParsing(false);
      setIsImporting(false);
      setProgress({ done: 0, total: 0 });
    }
  }, [isOpen, initialEntityType]);

  const spec = IMPORT_ENTITY_SPECS[selectedEntity];

  const handleDownloadTemplate = () => {
    downloadExcelTemplate(selectedEntity);
    showToast(`Modèle Excel « ${spec.shortLabel} » téléchargé (.xlsx).`, 'success');
  };

  const handleFileChosen = async (file: File | null | undefined) => {
    if (!file) return;
    setSelectedFile(file);
    setIsParsing(true);
    setParsedResult(null);
    try {
      const result = await parseExcelFileForEntity(file, selectedEntity);
      setParsedResult(result);
      if (result.validRows.length === 0 && result.errors.length > 0) {
        showToast('Aucune ligne valide trouvée — vérifiez les colonnes du modèle.', 'error');
      } else {
        showToast(
          `${result.validRows.length} ligne(s) prête(s) à importer${
            result.errors.length > 0 ? ` · ${result.errors.length} erreur(s)` : ''
          }.`,
          result.errors.length > 0 ? 'info' : 'success'
        );
      }
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setIsParsing(false);
    }
  };

  const handleSwitchEntity = async (next: ImportEntityType) => {
    setSelectedEntity(next);
    setParsedResult(null);
    if (selectedFile) {
      setIsParsing(true);
      try {
        const result = await parseExcelFileForEntity(selectedFile, next);
        setParsedResult(result);
      } catch {
        // ignorer
      } finally {
        setIsParsing(false);
      }
    }
  };

  const handleCommitImport = async () => {
    if (!parsedResult || parsedResult.validRows.length === 0 || isImporting) return;
    setIsImporting(true);
    setProgress({ done: 0, total: parsedResult.validRows.length });

    try {
      const operator = currentUser?.displayName || currentUser?.email || 'Administrateur';
      const summary = await commitImportedRows({
        siteId,
        entityType: selectedEntity,
        rows: parsedResult.validRows,
        exchangeRate,
        operator,
        upsertByCode,
        onProgress: (done, total) => setProgress({ done, total }),
      });

      showToast(
        `Importation réussie : ${summary.createdCount} créée(s), ${summary.updatedCount} mise(s) à jour${
          summary.linkedLotsCount > 0 ? ` · ${summary.linkedLotsCount} lot(s) FEFO synchronisé(s)` : ''
        }.`,
        'success'
      );
      onImportSuccess?.();
      onClose();
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const entityChoices = availableEntities && availableEntities.length > 1 ? availableEntities : null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isImporting) onClose();
      }}
      title={`Importation Excel — ${spec.shortLabel}`}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4 text-xs">
        {/* Sélecteur d'entité si plusieurs proposées */}
        {entityChoices && (
          <div className="flex flex-wrap gap-1.5 bg-[#080d1a] p-1.5 rounded-xl border border-slate-800">
            {entityChoices.map((id) => {
              const s = IMPORT_ENTITY_SPECS[id];
              const active = id === selectedEntity;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSwitchEntity(id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    active ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {s.shortLabel}
                </button>
              );
            })}
          </div>
        )}

        {/* ÉTAPE 1 : EXPORTER LE MODÈLE EXCEL */}
        <div className="bg-[#080d1a] border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-bold text-[10px] uppercase">
                Étape 1 · Modèle
              </span>
              <h3 className="font-bold text-sm text-white truncate">
                Télécharger le modèle Excel officiel (.xlsx)
              </h3>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {spec.description} Le fichier contient l’en-tête exact, des exemples prêts à remplacer et un onglet{' '}
              <strong className="text-slate-200">Instructions</strong>.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-2 shrink-0 transition-colors cursor-pointer shadow-sm"
          >
            <Download size={15} />
            <span>Télécharger le Modèle (.xlsx)</span>
          </button>
        </div>

        {/* Colonnes attendues */}
        <div className="bg-[#080d1a] border border-slate-800/80 rounded-xl p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300">
            <Info size={13} className="text-blue-400 shrink-0" />
            <span>Colonnes du modèle ({spec.columns.length}) — les champs avec * sont obligatoires :</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {spec.columns.map((col) => (
              <span
                key={col.key}
                className={`px-2 py-0.5 rounded-md text-[11px] border ${
                  col.required
                    ? 'bg-blue-600/15 border-blue-500/40 text-blue-300 font-semibold'
                    : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}
                title={col.description}
              >
                {col.header}
              </span>
            ))}
          </div>
        </div>

        {/* ÉTAPE 2 : IMPORTER LE FICHIER REMPLI */}
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-blue-500/15 border border-blue-500/30 text-blue-400 font-bold text-[10px] uppercase">
                Étape 2 · Fichier rempli
              </span>
              <span className="font-bold text-white text-xs">Charger votre fichier Excel complété</span>
            </div>

            <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={upsertByCode}
                onChange={(e) => setUpsertByCode(e.target.checked)}
                className="w-4 h-4 rounded text-blue-500 focus:ring-0"
              />
              <span>Mettre à jour si déjà existant ({spec.upsertHint})</span>
            </label>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFileChosen(f);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-5 text-center cursor-pointer transition-all ${
              isDragging
                ? 'border-blue-500 bg-blue-500/10'
                : 'border-slate-700 hover:border-blue-500/60 bg-[#080d1a]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileChosen(f);
                e.target.value = '';
              }}
            />

            {isParsing ? (
              <div className="flex items-center justify-center gap-2 py-2 text-blue-400 font-semibold">
                <RefreshCw size={18} className="animate-spin" />
                <span>Analyse et validation du classeur Excel en cours...</span>
              </div>
            ) : selectedFile ? (
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <FileSpreadsheet size={20} />
                </div>
                <div className="text-left min-w-0">
                  <div className="font-bold text-white text-xs truncate">{selectedFile.name}</div>
                  <div className="text-[11px] text-slate-400">
                    {(selectedFile.size / 1024).toFixed(1)} Ko · Cliquez ici pour choisir un autre fichier
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 py-1">
                <Upload size={24} className="mx-auto text-blue-400" />
                <div className="font-bold text-slate-200 text-xs">
                  Cliquez ou glissez-déposez votre fichier <span className="text-blue-400">.xlsx / .xls / .csv</span> ici
                </div>
                <div className="text-[11px] text-slate-400">
                  Vos données sont contrôlées ligne par ligne avant enregistrement dans la base active.
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ÉTAPE 3 : APERÇU & VALIDATION */}
        {parsedResult && (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-purple-500/15 border border-purple-500/30 text-purple-300 font-bold text-[10px] uppercase">
                  Étape 3 · Aperçu
                </span>
                <span className="text-xs font-bold text-white">
                  Feuille « {parsedResult.sheetName} »
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 tabular-nums">
                <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 text-[11px] font-semibold">
                  Lues : {parsedResult.totalRawRows}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold flex items-center gap-1">
                  <CheckCircle2 size={12} /> Valides : {parsedResult.validRows.length}
                </span>
                {parsedResult.errors.length > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 text-[11px] font-bold flex items-center gap-1">
                    <AlertTriangle size={12} /> Erreurs : {parsedResult.errors.length}
                  </span>
                )}
              </div>
            </div>

            {parsedResult.errors.length > 0 && (
              <div className="bg-rose-950/30 border border-rose-500/30 rounded-xl p-3 space-y-1 max-h-32 overflow-y-auto">
                <div className="text-[11px] font-bold text-rose-400">
                  Lignes ignorées pour anomalie ({parsedResult.errors.length}) :
                </div>
                {parsedResult.errors.slice(0, 20).map((err, i) => (
                  <div key={i} className="text-[11px] text-rose-200 font-mono">
                    • {err.message}
                  </div>
                ))}
                {parsedResult.errors.length > 20 && (
                  <div className="text-[11px] text-rose-300 italic">
                    ... et {parsedResult.errors.length - 20} autre(s) erreur(s).
                  </div>
                )}
              </div>
            )}

            {parsedResult.validRows.length > 0 && (
              <div className="bg-[#080d1a] border border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-h-52">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="sticky top-0 bg-[#11192b] border-b border-slate-800 text-slate-300 font-bold uppercase">
                      <tr>
                        <th className="py-2 px-3">#</th>
                        {parsedResult.previewColumns.map((col) => (
                          <th key={col.key} className="py-2 px-3 whitespace-nowrap">
                            {col.header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {parsedResult.validRows.slice(0, 30).map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-800/30">
                          <td className="py-1.5 px-3 font-mono text-slate-500">{idx + 1}</td>
                          {parsedResult.previewColumns.map((col) => {
                            const v = row[col.key];
                            const disp =
                              typeof v === 'boolean'
                                ? v
                                  ? 'OUI'
                                  : 'NON'
                                : v === undefined || v === null
                                ? '—'
                                : String(v);
                            return (
                              <td key={col.key} className="py-1.5 px-3 text-slate-200 whitespace-nowrap max-w-[200px] truncate">
                                {disp}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {parsedResult.validRows.length > 30 && (
                  <div className="px-3 py-1.5 border-t border-slate-800 text-[11px] text-slate-400 text-center">
                    Aperçu des 30 premières lignes sur {parsedResult.validRows.length} lignes valides prêtes à importer.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Barre de progression lors de l'import */}
        {isImporting && progress.total > 0 && (
          <div className="space-y-1.5 bg-[#080d1a] border border-blue-500/30 rounded-xl p-3">
            <div className="flex justify-between text-[11px] font-bold text-blue-300 tabular-nums">
              <span>Enregistrement en cours dans la base de données...</span>
              <span>
                {progress.done} / {progress.total}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 transition-all duration-150"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Actions Pied de modale */}
        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2 border-t border-slate-800">
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <X size={14} /> Annuler
          </button>

          <button
            type="button"
            disabled={isImporting || isParsing || !parsedResult || parsedResult.validRows.length === 0}
            onClick={handleCommitImport}
            className="min-h-[40px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isImporting ? (
              <>
                <RefreshCw size={14} className="animate-spin" />
                <span>Importation ({progress.done}/{progress.total})...</span>
              </>
            ) : (
              <>
                <Upload size={14} />
                <span>
                  Importer {parsedResult?.validRows.length || 0} ligne(s)
                </span>
                <ArrowRight size={14} />
              </>
            )}
          </button>
        </div>
      </div>
    </Modal>
  );
}
