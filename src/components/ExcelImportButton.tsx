import { useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import type { ImportEntityType } from '../lib/excelImport';
import ExcelImportModal from './ExcelImportModal';

interface ExcelImportButtonProps {
  entityType: ImportEntityType;
  availableEntities?: ImportEntityType[];
  label?: string;
  exchangeRate?: number;
  onImportSuccess?: () => void;
  className?: string;
}

export default function ExcelImportButton({
  entityType,
  availableEntities,
  label = 'Importer Excel',
  exchangeRate = 2230,
  onImportSuccess,
  className = '',
}: ExcelImportButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600/15 border border-emerald-500/40 hover:bg-emerald-600/25 text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${className}`}
        title="Télécharger le modèle Excel (.xlsx) ou importer des données remplies"
      >
        <FileSpreadsheet size={15} className="text-emerald-400 shrink-0" />
        <span>{label}</span>
      </button>

      <ExcelImportModal
        isOpen={open}
        onClose={() => setOpen(false)}
        entityType={entityType}
        availableEntities={availableEntities}
        exchangeRate={exchangeRate}
        onImportSuccess={onImportSuccess}
      />
    </>
  );
}
