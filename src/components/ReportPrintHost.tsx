import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  getEstablishmentMeta,
  REPORT_PRINT_EVENT,
  type ReportPayload,
} from '../lib/reportExport';

export default function ReportPrintHost() {
  const [activeReport, setActiveReport] = useState<ReportPayload | null>(null);

  useEffect(() => {
    let cleanupTimer: number | null = null;

    const cleanupPrint = () => {
      document.body.classList.remove('shekinah-printing');
      document.body.classList.remove('shekinah-print-landscape');
      setActiveReport(null);
      if (cleanupTimer !== null) {
        window.clearTimeout(cleanupTimer);
        cleanupTimer = null;
      }
    };

    const handlePrintRequest = (event: Event) => {
      const customEv = event as CustomEvent<ReportPayload>;
      const payload = customEv.detail;
      if (!payload) return;

      const isLandscape =
        payload.orientation === 'landscape' ||
        (!payload.orientation &&
          Math.max(0, ...payload.sections.map((s) => s.columns.length)) >= 6);

      document.body.classList.add('shekinah-printing');
      if (isLandscape) {
        document.body.classList.add('shekinah-print-landscape');
      } else {
        document.body.classList.remove('shekinah-print-landscape');
      }

      setActiveReport(payload);

      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          window.print();
          cleanupTimer = window.setTimeout(cleanupPrint, 1200);
        });
      });
    };

    window.addEventListener(REPORT_PRINT_EVENT, handlePrintRequest);
    window.addEventListener('afterprint', cleanupPrint);

    return () => {
      window.removeEventListener(REPORT_PRINT_EVENT, handlePrintRequest);
      window.removeEventListener('afterprint', cleanupPrint);
      if (cleanupTimer !== null) {
        window.clearTimeout(cleanupTimer);
      }
      document.body.classList.remove('shekinah-printing');
      document.body.classList.remove('shekinah-print-landscape');
    };
  }, []);

  if (!activeReport || typeof document === 'undefined') {
    return null;
  }

  const company = getEstablishmentMeta(activeReport.company);
  const generatedLabel = new Date().toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return createPortal(
    <div id="shekinah-print-root" className="hidden print:block bg-white text-slate-900 font-sans p-4">
      {/* En-tête officiel de l'officine */}
      <header className="border-b-2 border-blue-700 pb-3 mb-4 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-extrabold tracking-tight text-blue-800 uppercase">
            {company.name}
          </h1>
          <p className="text-[11px] text-slate-700">
            RCCM : {company.rccm} · NIF : {company.nif} · Ordre : {company.orderNumber}
          </p>
          <p className="text-[11px] text-slate-600">
            {company.address} · Tél : {company.phone}
          </p>
        </div>
        <div className="text-right text-[11px] text-slate-700 shrink-0">
          <div className="font-bold text-slate-900">Édité le {generatedLabel}</div>
          <div>Site : {activeReport.siteName || 'Principal'}</div>
          <div>Opérateur : {activeReport.operator || 'Système'}</div>
        </div>
      </header>

      {/* Titre du document */}
      <div className="mb-4">
        <h2 className="text-base font-bold text-slate-900">{activeReport.title}</h2>
        {(activeReport.subtitle || activeReport.periodLabel) && (
          <p className="text-xs text-slate-600 mt-0.5">
            {[
              activeReport.subtitle,
              activeReport.periodLabel ? `Période : ${activeReport.periodLabel}` : '',
            ]
              .filter(Boolean)
              .join(' — ')}
          </p>
        )}
      </div>

      {/* Synthèse KPI */}
      {activeReport.summary && activeReport.summary.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-5">
          {activeReport.summary.map((item, idx) => (
            <div
              key={idx}
              className="border border-slate-300 rounded-md px-2.5 py-2 bg-slate-50"
            >
              <div className="text-[9px] font-bold uppercase text-slate-500">
                {item.label}
              </div>
              <div className="text-xs font-extrabold text-slate-900 mt-0.5 tabular-nums">
                {item.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Sections & Tableaux */}
      <div className="space-y-5">
        {activeReport.sections.map((section, sIdx) => (
          <section key={sIdx} className="break-inside-auto">
            {(activeReport.sections.length > 1 || sIdx > 0) && (
              <h3 className="text-xs font-bold uppercase tracking-wide text-blue-800 mb-1.5">
                {section.title}
              </h3>
            )}
            {section.subtitle && (
              <p className="text-[11px] text-slate-600 mb-2">{section.subtitle}</p>
            )}

            <table className="w-full border-collapse text-[10.5px]">
              <thead>
                <tr className="bg-blue-700 text-white">
                  {section.columns.map((col) => (
                    <th
                      key={col.key}
                      className={`border border-blue-800 px-2 py-1.5 font-bold ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                          ? 'text-center'
                          : 'text-left'
                      }`}
                    >
                      {col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {section.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={section.columns.length}
                      className="border border-slate-300 px-3 py-4 text-center text-slate-500 italic"
                    >
                      Aucune donnée disponible pour cette sélection.
                    </td>
                  </tr>
                ) : (
                  section.rows.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className={rIdx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}
                    >
                      {section.columns.map((col) => (
                        <td
                          key={col.key}
                          className={`border border-slate-300 px-2 py-1 text-slate-900 tabular-nums ${
                            col.align === 'right'
                              ? 'text-right font-mono'
                              : col.align === 'center'
                              ? 'text-center'
                              : 'text-left'
                          }`}
                        >
                          {String(row[col.key] ?? '')}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        ))}
      </div>

      {/* Pied de page & signature */}
      <footer className="mt-6 pt-3 border-t border-slate-300 flex items-center justify-between text-[10px] text-slate-600">
        <span>{company.name} — Document officiel généré par SHEKINAH PHARMA ERP</span>
        <span className="font-semibold text-slate-800">
          Visa Pharmacien Titulaire / Direction : ________________________
        </span>
      </footer>
    </div>,
    document.body
  );
}
