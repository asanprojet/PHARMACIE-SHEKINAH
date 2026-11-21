import { useState } from 'react';
import {
  Printer,
  FileText,
  FileSpreadsheet,
  FileType,
  Download,
  ChevronDown,
  Loader2,
} from 'lucide-react';
import {
  exportReportToExcel,
  exportReportToPDF,
  exportReportToWord,
  triggerReportPrint,
  type ReportPayload,
} from '../lib/reportExport';
import { useToast } from '../ToastContext';

interface ReportExportMenuProps {
  buildReport: () => ReportPayload;
  label?: string;
  variant?: 'dropdown' | 'inline';
  className?: string;
}

export default function ReportExportMenu({
  buildReport,
  label = 'Imprimer / Exporter',
  variant = 'dropdown',
  className = '',
}: ReportExportMenuProps) {
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [busyFormat, setBusyFormat] = useState<'print' | 'pdf' | 'word' | 'excel' | null>(null);

  const handleAction = async (format: 'print' | 'pdf' | 'word' | 'excel') => {
    if (busyFormat) return;
    setBusyFormat(format);
    setOpen(false);
    try {
      const payload = buildReport();
      if (format === 'print') {
        triggerReportPrint(payload);
        showToast('Préparation de l’impression du rapport...', 'info');
      } else if (format === 'pdf') {
        exportReportToPDF(payload);
        showToast('Rapport enregistré au format PDF (.pdf).', 'success');
      } else if (format === 'excel') {
        exportReportToExcel(payload);
        showToast('Rapport enregistré au format Excel (.xlsx).', 'success');
      } else if (format === 'word') {
        await exportReportToWord(payload);
        showToast('Rapport enregistré au format Word (.docx).', 'success');
      }
    } catch (err: any) {
      console.error('Report export failed:', err);
      showToast(err?.message || 'Erreur lors de la génération du rapport.', 'error');
    } finally {
      setBusyFormat(null);
    }
  };

  if (variant === 'inline') {
    return (
      <div className={`flex flex-wrap items-center gap-2 ${className}`}>
        <button
          type="button"
          onClick={() => handleAction('print')}
          disabled={busyFormat !== null}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700/80 hover:bg-slate-800 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {busyFormat === 'print' ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} className="text-slate-300" />}
          <span>Imprimer</span>
        </button>

        <button
          type="button"
          onClick={() => handleAction('pdf')}
          disabled={busyFormat !== null}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {busyFormat === 'pdf' ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />}
          <span>PDF</span>
        </button>

        <button
          type="button"
          onClick={() => handleAction('word')}
          disabled={busyFormat !== null}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {busyFormat === 'word' ? <Loader2 size={14} className="animate-spin" /> : <FileType size={14} />}
          <span>Word (.docx)</span>
        </button>

        <button
          type="button"
          onClick={() => handleAction('excel')}
          disabled={busyFormat !== null}
          className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {busyFormat === 'excel' ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
          <span>Excel (.xlsx)</span>
        </button>
      </div>
    );
  }

  return (
    <div className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={busyFormat !== null}
        className="w-full sm:w-auto justify-center min-h-[40px] flex items-center gap-2 px-3.5 py-2 text-xs font-bold bg-slate-900 border border-slate-700/80 hover:bg-slate-800 text-slate-200 rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
      >
        {busyFormat ? (
          <Loader2 size={15} className="animate-spin text-blue-400 shrink-0" />
        ) : (
          <Download size={15} className="text-blue-400 shrink-0" />
        )}
        <span>{busyFormat ? 'Génération...' : label}</span>
        <ChevronDown size={14} className="text-slate-400 shrink-0" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 w-60 bg-[#0c1222] border border-slate-800 rounded-xl shadow-2xl p-1.5 z-50 space-y-1">
            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-800/80">
              Impression &amp; Formats Fichier
            </div>

            <button
              type="button"
              onClick={() => handleAction('print')}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs font-semibold text-slate-200 hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <Printer size={15} className="text-slate-300 shrink-0" />
              <div>
                <div className="text-white">Imprimer le rapport</div>
                <div className="text-[10px] text-slate-400">Mise en page A4 directe</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleAction('pdf')}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs font-semibold text-slate-200 hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <FileText size={15} className="text-rose-400 shrink-0" />
              <div>
                <div className="text-white">Enregistrer en PDF (.pdf)</div>
                <div className="text-[10px] text-slate-400">Document officiel certifié</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleAction('word')}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs font-semibold text-slate-200 hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <FileType size={15} className="text-blue-400 shrink-0" />
              <div>
                <div className="text-white">Enregistrer en Word (.docx)</div>
                <div className="text-[10px] text-slate-400">Modifiable Microsoft Word</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleAction('excel')}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs font-semibold text-slate-200 hover:bg-slate-800/70 transition-colors cursor-pointer"
            >
              <FileSpreadsheet size={15} className="text-emerald-400 shrink-0" />
              <div>
                <div className="text-white">Enregistrer en Excel (.xlsx)</div>
                <div className="text-[10px] text-slate-400">Classeur tableaux &amp; calculs</div>
              </div>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
