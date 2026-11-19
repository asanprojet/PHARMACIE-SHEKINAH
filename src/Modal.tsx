import { X } from 'lucide-react';

export default function Modal({
  isOpen,
  onClose,
  title,
  children,
  maxWidth = 'max-w-md',
}: {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4 z-50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`bg-[#0c1222] border border-slate-700/80 rounded-t-2xl sm:rounded-2xl w-full ${maxWidth} max-h-[92dvh] flex flex-col shadow-2xl relative pb-safe`}
      >
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-3 border-b border-slate-800 shrink-0">
          <h3 className="text-sm sm:text-base font-bold text-white tracking-tight leading-snug line-clamp-2">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fenêtre"
            className="text-slate-400 hover:text-white min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 flex-1">
          {children}
        </div>
      </div>
    </div>
  );
}
