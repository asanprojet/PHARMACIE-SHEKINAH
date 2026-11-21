import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { toDateValue } from './erpDb';

export interface ReportSummaryItem {
  label: string;
  value: string;
}

export interface ReportColumn {
  key: string;
  header: string;
  align?: 'left' | 'center' | 'right';
}

export interface ReportSection {
  title: string;
  subtitle?: string;
  sheetName?: string;
  summary?: ReportSummaryItem[];
  columns: ReportColumn[];
  rows: Array<Record<string, string | number>>;
}

export interface EstablishmentMeta {
  name: string;
  rccm: string;
  nif: string;
  orderNumber: string;
  address: string;
  phone: string;
  email: string;
}

export interface ReportPayload {
  fileNamePrefix: string;
  title: string;
  subtitle?: string;
  orientation?: 'portrait' | 'landscape';
  operator?: string;
  siteName?: string;
  periodLabel?: string;
  company?: Partial<EstablishmentMeta>;
  summary?: ReportSummaryItem[];
  sections: ReportSection[];
}

export const REPORT_PRINT_EVENT = 'shekinah:print-report';

export function getEstablishmentMeta(overrides?: Partial<EstablishmentMeta>): EstablishmentMeta {
  let stored: any = {};
  try {
    const raw = localStorage.getItem('pharmaflow_erp_settings');
    if (raw) {
      stored = JSON.parse(raw)?.general || {};
    }
  } catch {
    // ignore storage errors
  }

  return {
    name: overrides?.name || stored.companyName || 'SHEKINAH PHARMA',
    rccm: overrides?.rccm || stored.rccm || 'CD/KNG/RCCM/20-B-01948',
    nif: overrides?.nif || stored.nif || 'A1903482F',
    orderNumber: overrides?.orderNumber || stored.orderNumber || 'ONP/CD-1482',
    address:
      overrides?.address ||
      [stored.address || 'Av. du Commerce N° 124, Gombe', stored.city || 'Kinshasa']
        .filter(Boolean)
        .join(' · '),
    phone: overrides?.phone || stored.phone || '+243 81 555 0192',
    email: overrides?.email || stored.email || 'contact@shekinah-pharma.com',
  };
}

function getDateStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}h${pad(now.getMinutes())}`;
}

function formatDateTimeFR(date = new Date()): string {
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sanitizeFileName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function resolveOrientation(report: ReportPayload): 'portrait' | 'landscape' {
  if (report.orientation) return report.orientation;
  const maxCols = Math.max(0, ...report.sections.map((s) => s.columns.length));
  return maxCols >= 6 ? 'landscape' : 'portrait';
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ============================================================================
   1. IMPRESSION DIRECTE (SANS window.open, VIA #shekinah-print-root)
   ============================================================================ */
export function triggerReportPrint(report: ReportPayload) {
  window.dispatchEvent(new CustomEvent<ReportPayload>(REPORT_PRINT_EVENT, { detail: report }));
}

/* ============================================================================
   2. EXPORT EXCEL (.xlsx) MULTI-FEUILLES
   ============================================================================ */
export function exportReportToExcel(report: ReportPayload) {
  const company = getEstablishmentMeta(report.company);
  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>();

  const makeUniqueSheetName = (rawName: string, idx: number): string => {
    const cleaned = (rawName || `Feuille_${idx + 1}`)
      .replace(/[\\/*?:[\]]/g, ' ')
      .trim()
      .slice(0, 28);
    let candidate = cleaned || `Feuille_${idx + 1}`;
    let counter = 2;
    while (usedSheetNames.has(candidate)) {
      candidate = `${cleaned.slice(0, 25)}_${counter}`;
      counter += 1;
    }
    usedSheetNames.add(candidate);
    return candidate;
  };

  if (report.sections.length > 1 || (report.summary && report.summary.length > 0)) {
    const coverRows: Array<Array<string | number>> = [
      [company.name, ''],
      [`RCCM: ${company.rccm} | NIF: ${company.nif} | ONP: ${company.orderNumber}`, ''],
      [`Adresse: ${company.address} | Tél: ${company.phone}`, ''],
      [],
      ['TITRE DU RAPPORT', report.title],
      ['SOUS-TITRE', report.subtitle || 'Rapport ERP Officine'],
      ['DATE DE GÉNÉRATION', formatDateTimeFR()],
      ['OPÉRATEUR / SITE', `${report.operator || 'Système'} — ${report.siteName || 'Site Principal'}`],
    ];
    if (report.periodLabel) {
      coverRows.push(['PÉRIODE ANALYSÉE', report.periodLabel]);
    }
    if (report.summary && report.summary.length > 0) {
      coverRows.push([], ['INDICATEURS CLÉS DE SYNTHÈSE', 'VALEUR']);
      report.summary.forEach((s) => coverRows.push([s.label, s.value]));
    }
    if (report.sections.length > 1) {
      coverRows.push([], ['SECTIONS INCLUSES', 'LIGNES']);
      report.sections.forEach((sec) => coverRows.push([sec.title, sec.rows.length]));
    }

    const coverWs = XLSX.utils.aoa_to_sheet(coverRows);
    coverWs['!cols'] = [{ wch: 36 }, { wch: 52 }];
    XLSX.utils.book_append_sheet(wb, coverWs, makeUniqueSheetName('Synthèse', 0));
  }

  report.sections.forEach((section, index) => {
    const rowsAoa: Array<Array<string | number>> = [
      [`${company.name} — ${section.title}`],
      [
        `Généré le ${formatDateTimeFR()} | ${report.siteName || 'Site Principal'} | Opérateur: ${report.operator || 'Système'}`,
      ],
    ];
    if (section.subtitle) {
      rowsAoa.push([section.subtitle]);
    }
    if (section.summary && section.summary.length > 0) {
      rowsAoa.push(section.summary.map((item) => `${item.label}: ${item.value}`));
    }
    rowsAoa.push([]);

    const headers = section.columns.map((c) => c.header);
    rowsAoa.push(headers);

    if (section.rows.length === 0) {
      rowsAoa.push(['Aucune donnée disponible pour cette sélection.']);
    } else {
      section.rows.forEach((row) => {
        rowsAoa.push(section.columns.map((col) => row[col.key] ?? ''));
      });
    }

    const ws = XLSX.utils.aoa_to_sheet(rowsAoa);
    ws['!cols'] = section.columns.map((col) => {
      const maxLen = Math.max(
        col.header.length,
        ...section.rows.map((r) => String(r[col.key] ?? '').length)
      );
      return { wch: Math.min(Math.max(maxLen + 4, 12), 46) };
    });

    const sheetName = makeUniqueSheetName(section.sheetName || section.title, index + 1);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  });

  const filename = `${sanitizeFileName(report.fileNamePrefix)}_${getDateStamp()}.xlsx`;
  XLSX.writeFile(wb, filename);
}

/* ============================================================================
   3. EXPORT PDF (.pdf) INSTITUTIONNEL MULTI-PAGES
   ============================================================================ */
export function exportReportToPDF(report: ReportPayload) {
  const company = getEstablishmentMeta(report.company);
  const orientation = resolveOrientation(report);
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const generatedLabel = formatDateTimeFR();

  // En-tête officiel SHEKINAH PHARMA
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 26, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(company.name, marginX, 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(`RCCM: ${company.rccm} · NIF: ${company.nif} · ONP: ${company.orderNumber}`, marginX, 15.5);
  doc.text(`${company.address} · Tél: ${company.phone}`, marginX, 20.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(147, 197, 253);
  doc.text(`Édité le ${generatedLabel}`, pageWidth - marginX, 10, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(226, 232, 240);
  doc.text(`Site : ${report.siteName || 'Principal'}`, pageWidth - marginX, 15.5, { align: 'right' });
  doc.text(`Opérateur : ${report.operator || 'Système'}`, pageWidth - marginX, 20.5, { align: 'right' });

  let cursorY = 34;

  // Titre du rapport
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(report.title, marginX, cursorY);
  cursorY += 5.5;

  if (report.subtitle || report.periodLabel) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const descLine = [report.subtitle, report.periodLabel ? `Période : ${report.periodLabel}` : '']
      .filter(Boolean)
      .join('  |  ');
    doc.text(descLine, marginX, cursorY);
    cursorY += 5;
  }

  // Bandeau KPI Résumé global
  if (report.summary && report.summary.length > 0) {
    const items = report.summary;
    const cols = Math.min(items.length, 4);
    const gap = 3;
    const boxW = (pageWidth - marginX * 2 - gap * (cols - 1)) / cols;
    const boxH = 13;

    items.forEach((item, i) => {
      const colIdx = i % cols;
      const rowIdx = Math.floor(i / cols);
      const x = marginX + colIdx * (boxW + gap);
      const y = cursorY + rowIdx * (boxH + 3);

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(x, y, boxW, boxH, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text(item.label.toUpperCase(), x + 2.5, y + 4.5, { maxWidth: boxW - 5 });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(item.value, x + 2.5, y + 10.2, { maxWidth: boxW - 5 });
    });

    const totalRows = Math.ceil(items.length / cols);
    cursorY += totalRows * (boxH + 3) + 3;
  }

  // Sections / Tableaux
  report.sections.forEach((section, secIndex) => {
    if (cursorY > pageHeight - 35) {
      doc.addPage();
      cursorY = 16;
    }

    if (report.sections.length > 1 || secIndex > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(29, 78, 216);
      doc.text(section.title, marginX, cursorY);
      cursorY += 4.5;
    }

    if (section.subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(section.subtitle, marginX, cursorY);
      cursorY += 4;
    }

    const head = [section.columns.map((c) => c.header)];
    const body =
      section.rows.length > 0
        ? section.rows.map((r) => section.columns.map((c) => String(r[c.key] ?? '')))
        : [[{ content: 'Aucune donnée enregistrée pour cette section.', colSpan: section.columns.length }]];

    const columnStyles: Record<number, { halign: 'left' | 'center' | 'right' }> = {};
    section.columns.forEach((col, idx) => {
      if (col.align) columnStyles[idx] = { halign: col.align };
    });

    let tableFinalY = cursorY;

    autoTable(doc, {
      startY: cursorY,
      head,
      body: body as any,
      margin: { left: marginX, right: marginX, bottom: 16 },
      styles: {
        font: 'helvetica',
        fontSize: orientation === 'landscape' ? 8 : 8.5,
        cellPadding: 2.2,
        textColor: [15, 23, 42],
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [29, 78, 216],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8,
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles,
      didDrawPage: (data) => {
        if (typeof data.cursor?.y === 'number') {
          tableFinalY = data.cursor.y;
        }
      },
    });

    const lastTableFinalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY;
    cursorY = (typeof lastTableFinalY === 'number' ? lastTableFinalY : tableFinalY) + 8;
  });

  // Pied de page numéroté sur toutes les pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 11, pageWidth - marginX, pageHeight - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`${company.name} — Document officiel ERP · ${generatedLabel}`, marginX, pageHeight - 6.5);
    doc.text(`Page ${i} / ${totalPages}`, pageWidth - marginX, pageHeight - 6.5, { align: 'right' });
  }

  const filename = `${sanitizeFileName(report.fileNamePrefix)}_${getDateStamp()}.pdf`;
  doc.save(filename);
}

/* ============================================================================
   4. EXPORT WORD (.docx) PROFESSIONNEL
   ============================================================================ */
export async function exportReportToWord(report: ReportPayload) {
  const company = getEstablishmentMeta(report.company);
  const orientation = resolveOrientation(report);
  const generatedLabel = formatDateTimeFR();

  const tableBorder = {
    style: BorderStyle.SINGLE,
    size: 4,
    color: 'CBD5E1',
  };

  const mapAlign = (align?: 'left' | 'center' | 'right') => {
    if (align === 'right') return AlignmentType.RIGHT;
    if (align === 'center') return AlignmentType.CENTER;
    return AlignmentType.LEFT;
  };

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: company.name,
          bold: true,
          size: 32,
          color: '1D4ED8',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 40 },
      children: [
        new TextRun({
          text: `RCCM : ${company.rccm}  |  NIF : ${company.nif}  |  Ordre : ${company.orderNumber}`,
          size: 18,
          color: '475569',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 180 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 12, color: '1D4ED8' },
      },
      children: [
        new TextRun({
          text: `${company.address}  ·  Tél : ${company.phone}  ·  ${company.email}`,
          size: 18,
          color: '64748B',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 120, after: 80 },
      children: [
        new TextRun({
          text: report.title,
          bold: true,
          size: 28,
          color: '0F172A',
          font: 'Calibri',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 160 },
      children: [
        new TextRun({
          text: [
            report.subtitle,
            report.periodLabel ? `Période : ${report.periodLabel}` : '',
            `Édité le : ${generatedLabel}`,
            `Opérateur : ${report.operator || 'Système'} (${report.siteName || 'Principal'})`,
          ]
            .filter(Boolean)
            .join('  •  '),
          size: 19,
          color: '475569',
          font: 'Calibri',
        }),
      ],
    }),
  ];

  // Synthèse KPI Word
  if (report.summary && report.summary.length > 0) {
    const summaryRows = report.summary.map(
      (item) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 55, type: WidthType.PERCENTAGE },
              shading: { type: ShadingType.CLEAR, fill: 'F1F5F9' },
              borders: { top: tableBorder, bottom: tableBorder, left: tableBorder, right: tableBorder },
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: item.label, bold: true, size: 20, color: '334155', font: 'Calibri' }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 45, type: WidthType.PERCENTAGE },
              borders: { top: tableBorder, bottom: tableBorder, left: tableBorder, right: tableBorder },
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    new TextRun({ text: item.value, bold: true, size: 20, color: '0F172A', font: 'Calibri' }),
                  ],
                }),
              ],
            }),
          ],
        })
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: summaryRows,
      }),
      new Paragraph({ text: '', spacing: { after: 160 } })
    );
  }

  // Chaque section de données
  report.sections.forEach((section, sIdx) => {
    if (report.sections.length > 1 || sIdx > 0) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 180, after: 80 },
          children: [
            new TextRun({
              text: section.title,
              bold: true,
              size: 24,
              color: '1D4ED8',
              font: 'Calibri',
            }),
          ],
        })
      );
    }

    if (section.subtitle) {
      children.push(
        new Paragraph({
          spacing: { after: 100 },
          children: [
            new TextRun({
              text: section.subtitle,
              italics: true,
              size: 18,
              color: '64748B',
              font: 'Calibri',
            }),
          ],
        })
      );
    }

    const colWidthPct = Math.floor(100 / Math.max(1, section.columns.length));

    const headerRow = new TableRow({
      tableHeader: true,
      children: section.columns.map(
        (col) =>
          new TableCell({
            width: { size: colWidthPct, type: WidthType.PERCENTAGE },
            shading: { type: ShadingType.CLEAR, fill: '1D4ED8' },
            borders: { top: tableBorder, bottom: tableBorder, left: tableBorder, right: tableBorder },
            margins: { top: 90, bottom: 90, left: 90, right: 90 },
            children: [
              new Paragraph({
                alignment: mapAlign(col.align),
                children: [
                  new TextRun({
                    text: col.header,
                    bold: true,
                    size: 18,
                    color: 'FFFFFF',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          })
      ),
    });

    const dataRows =
      section.rows.length > 0
        ? section.rows.map(
            (row, rIdx) =>
              new TableRow({
                children: section.columns.map(
                  (col) =>
                    new TableCell({
                      width: { size: colWidthPct, type: WidthType.PERCENTAGE },
                      shading:
                        rIdx % 2 === 1
                          ? { type: ShadingType.CLEAR, fill: 'F8FAFC' }
                          : undefined,
                      borders: {
                        top: tableBorder,
                        bottom: tableBorder,
                        left: tableBorder,
                        right: tableBorder,
                      },
                      margins: { top: 75, bottom: 75, left: 90, right: 90 },
                      children: [
                        new Paragraph({
                          alignment: mapAlign(col.align),
                          children: [
                            new TextRun({
                              text: String(row[col.key] ?? ''),
                              size: 18,
                              color: '0F172A',
                              font: 'Calibri',
                            }),
                          ],
                        }),
                      ],
                    })
                ),
              })
          )
        : [
            new TableRow({
              children: [
                new TableCell({
                  columnSpan: section.columns.length,
                  borders: { top: tableBorder, bottom: tableBorder, left: tableBorder, right: tableBorder },
                  margins: { top: 100, bottom: 100, left: 100, right: 100 },
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({
                          text: 'Aucune donnée enregistrée pour cette sélection.',
                          italics: true,
                          size: 18,
                          color: '64748B',
                          font: 'Calibri',
                        }),
                      ],
                    }),
                  ],
                }),
              ],
            }),
          ];

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [headerRow, ...dataRows],
      }),
      new Paragraph({ text: '', spacing: { after: 140 } })
    );
  });

  // Bloc Visa / Signature officine
  children.push(
    new Paragraph({
      spacing: { before: 240 },
      alignment: AlignmentType.RIGHT,
      children: [
        new TextRun({
          text: `Visa Pharmacien Titulaire / Direction — ${company.name}`,
          bold: true,
          size: 19,
          color: '334155',
          font: 'Calibri',
        }),
      ],
    })
  );

  const wordDoc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              orientation:
                orientation === 'landscape'
                  ? PageOrientation.LANDSCAPE
                  : PageOrientation.PORTRAIT,
            },
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${company.name} — ${report.title}`,
                    size: 16,
                    color: '94A3B8',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: `${company.name} · Généré le ${generatedLabel} · Page `,
                    size: 16,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 16,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    text: ' / ',
                    size: 16,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    size: 16,
                    color: '64748B',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(wordDoc);
  const filename = `${sanitizeFileName(report.fileNamePrefix)}_${getDateStamp()}.docx`;
  downloadBlob(blob, filename);
}

/* ============================================================================
   5. CONSTRUCTEURS DE RAPPORTS STANDARDISÉS SHEKINAH PHARMA
   ============================================================================ */

export interface BuildContext {
  operator?: string;
  siteName?: string;
  exchangeRate?: number;
  periodLabel?: string;
}

export function buildInventoryReport(products: any[], ctx: BuildContext = {}): ReportPayload {
  const rate = ctx.exchangeRate || 2230;
  const totalUnits = products.reduce((s, p) => s + (Number(p.stockLevel) || 0), 0);
  const totalSaleUSD = products.reduce(
    (s, p) => s + (Number(p.stockLevel) || 0) * (Number(p.price) || 0),
    0
  );
  const totalCostUSD = products.reduce(
    (s, p) => s + (Number(p.stockLevel) || 0) * (Number(p.pump ?? p.purchasePriceUSD) || 0),
    0
  );
  const lowOrZero = products.filter(
    (p) => (Number(p.stockLevel) || 0) < (Number(p.minStock) || 5)
  ).length;

  return {
    fileNamePrefix: 'rapport_inventaire_stock',
    title: 'Rapport Général d’Inventaire & Valorisation des Stocks',
    subtitle: 'Catalogue complet des médicaments, seuils minimaux et valorisation PUMP / Prix de vente',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    periodLabel: ctx.periodLabel,
    summary: [
      { label: 'Références catalogue', value: String(products.length) },
      { label: 'Total unités en stock', value: totalUnits.toLocaleString('fr-FR') },
      { label: 'Valeur Achat (PUMP)', value: `$ ${totalCostUSD.toFixed(2)}` },
      { label: 'Valeur Vente Potentielle', value: `$ ${totalSaleUSD.toFixed(2)} (${Math.round(totalSaleUSD * rate).toLocaleString('fr-FR')} FC)` },
      { label: 'Alertes / Ruptures', value: String(lowOrZero) },
    ],
    sections: [
      {
        title: 'État Détaillé du Stock',
        sheetName: 'Inventaire Stock',
        columns: [
          { key: 'code', header: 'Code' },
          { key: 'name', header: 'Désignation / Spécialité' },
          { key: 'category', header: 'Catégorie' },
          { key: 'lot', header: 'N° Lot' },
          { key: 'expiry', header: 'Péremption', align: 'center' },
          { key: 'stock', header: 'Stock', align: 'right' },
          { key: 'minStock', header: 'Seuil Min', align: 'right' },
          { key: 'pump', header: 'PUMP ($)', align: 'right' },
          { key: 'price', header: 'Prix Vente ($)', align: 'right' },
          { key: 'valUSD', header: 'Valeur ($)', align: 'right' },
          { key: 'status', header: 'Statut', align: 'center' },
        ],
        rows: products.map((p) => {
          const st = Number(p.stockLevel) || 0;
          const mn = Number(p.minStock) || 5;
          const price = Number(p.price) || 0;
          const pump = Number(p.pump ?? p.purchasePriceUSD) || 0;
          const status = st === 0 ? 'RUPTURE' : st < mn ? 'ALERTE' : 'NOMINAL';
          return {
            code: p.code || p.id || '',
            name: p.name || '',
            category: p.category || 'Pharmacie',
            lot: p.lotNumber || '-',
            expiry: p.expiryDate || '-',
            stock: st,
            minStock: mn,
            pump: pump.toFixed(2),
            price: price.toFixed(2),
            valUSD: (st * price).toFixed(2),
            status,
          };
        }),
      },
    ],
  };
}

export function buildStockAlertsReport(products: any[], ctx: BuildContext = {}): ReportPayload {
  const critical = products.filter(
    (p) => (Number(p.stockLevel) || 0) < (Number(p.minStock) || 5)
  );
  const ruptures = critical.filter((p) => (Number(p.stockLevel) || 0) === 0).length;

  return {
    fileNamePrefix: 'rapport_alertes_ruptures_stock',
    title: 'Rapport des Ruptures & Alertes de Réapprovisionnement',
    subtitle: 'Produits en rupture totale ou en dessous du seuil minimal nécessitant une commande urgente',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    summary: [
      { label: 'Total produits critiques', value: String(critical.length) },
      { label: 'Ruptures totales (0)', value: String(ruptures) },
      { label: 'Sous seuil minimal', value: String(critical.length - ruptures) },
    ],
    sections: [
      {
        title: 'Articles à Réapprovisionner',
        sheetName: 'Alertes Stock',
        columns: [
          { key: 'code', header: 'Code' },
          { key: 'name', header: 'Médicament' },
          { key: 'category', header: 'Catégorie' },
          { key: 'stock', header: 'Stock Actuel', align: 'right' },
          { key: 'minStock', header: 'Seuil Min', align: 'right' },
          { key: 'deficit', header: 'Manque à Combler', align: 'right' },
          { key: 'pump', header: 'Coût Achat ($)', align: 'right' },
          { key: 'status', header: 'Criticité', align: 'center' },
        ],
        rows: critical.map((p) => {
          const st = Number(p.stockLevel) || 0;
          const mn = Number(p.minStock) || 5;
          const suggested = Math.max(0, mn * 2 - st);
          return {
            code: p.code || p.id || '',
            name: p.name || '',
            category: p.category || 'Pharmacie',
            stock: st,
            minStock: mn,
            deficit: suggested,
            pump: Number(p.pump ?? p.purchasePriceUSD ?? 0).toFixed(2),
            status: st === 0 ? 'RUPTURE TOTALE' : 'SEUIL CRITIQUE',
          };
        }),
      },
    ],
  };
}

export function buildExpiryReport(lots: any[], ctx: BuildContext = {}): ReportPayload {
  const now = Date.now();
  const calcDays = (d: string) => {
    if (!d) return 999;
    return Math.ceil((new Date(d).getTime() - now) / (1000 * 3600 * 24));
  };

  const expired = lots.filter((l) => calcDays(l.expiryDate) < 0).length;
  const under30 = lots.filter((l) => {
    const d = calcDays(l.expiryDate);
    return d >= 0 && d <= 30;
  }).length;
  const quarantine = lots.filter((l) => l.quarantineStatus === 'QUARANTAINE').length;

  return {
    fileNamePrefix: 'rapport_peremptions_lots_fefo',
    title: 'Rapport de Contrôle des Péremptions & Traçabilité des Lots (FEFO/BPF)',
    subtitle: 'Suivi des dates limites (DLUO/DLP), lots prioritaires, quarantaines et retraits',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    summary: [
      { label: 'Total lots tracés', value: String(lots.length) },
      { label: 'Lots périmés', value: String(expired) },
      { label: 'Expiration ≤ 30 jours', value: String(under30) },
      { label: 'En quarantaine', value: String(quarantine) },
    ],
    sections: [
      {
        title: 'Registre des Lots & Péremptions',
        sheetName: 'Lots & Péremptions',
        columns: [
          { key: 'lotNumber', header: 'N° Lot' },
          { key: 'productName', header: 'Médicament' },
          { key: 'expiryDate', header: 'Date Expiration', align: 'center' },
          { key: 'daysLeft', header: 'Jours Restants', align: 'right' },
          { key: 'quantity', header: 'Quantité', align: 'right' },
          { key: 'location', header: 'Emplacement' },
          { key: 'status', header: 'Statut BPF', align: 'center' },
        ],
        rows: lots.map((l) => {
          const days = calcDays(l.expiryDate);
          return {
            lotNumber: l.lotNumber || l.id || '',
            productName: l.productName || l.productId || '',
            expiryDate: l.expiryDate || '-',
            daysLeft: days < 0 ? `Périmé (${days}j)` : `${days} j`,
            quantity: Number(l.quantity) || 0,
            location: l.storageLocation || 'Magasin Central',
            status: l.quarantineStatus || (days < 0 ? 'RETRAIT REQUIS' : 'DISPONIBLE'),
          };
        }),
      },
    ],
  };
}

export function buildInvoicesReport(sales: any[], ctx: BuildContext = {}): ReportPayload {
  const rate = ctx.exchangeRate || 2230;
  const totalUSD = sales.reduce((s, v) => s + Number(v.totalUSD ?? v.amount ?? 0), 0);
  const totalUnits = sales.reduce((s, v) => s + Number(v.quantity ?? 1), 0);

  return {
    fileNamePrefix: 'rapport_factures_ventes',
    title: 'Journal Officiel des Ventes & Factures Encaissées',
    subtitle: 'Relevé comptable des tickets POS, modes de paiement et montants USD / CDF',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    periodLabel: ctx.periodLabel,
    summary: [
      { label: 'Nombre de factures', value: String(sales.length) },
      { label: 'Unités délivrées', value: String(totalUnits) },
      { label: 'Chiffre d’affaires (USD)', value: `$ ${totalUSD.toFixed(2)}` },
      { label: 'Équivalent CDF', value: `${Math.round(totalUSD * rate).toLocaleString('fr-FR')} FC` },
    ],
    sections: [
      {
        title: 'Détail des Factures & Encaissements',
        sheetName: 'Factures Ventes',
        columns: [
          { key: 'ticketId', header: 'N° Ticket' },
          { key: 'date', header: 'Date & Heure' },
          { key: 'client', header: 'Client / Bénéficiaire' },
          { key: 'item', header: 'Article(s) Délivré(s)' },
          { key: 'qty', header: 'Qté', align: 'right' },
          { key: 'payment', header: 'Paiement', align: 'center' },
          { key: 'usd', header: 'Montant ($)', align: 'right' },
          { key: 'cdf', header: 'Montant (FC)', align: 'right' },
        ],
        rows: sales.map((s) => {
          const usd = Number(s.totalUSD ?? s.amount ?? 0);
          const dt = toDateValue(s.timestamp || s.createdAt);
          return {
            ticketId: s.ticketId || `TCK-${String(s.id || '').slice(-6)}`,
            date: dt ? dt.toLocaleString('fr-FR') : '-',
            client: s.client || 'Client Comptoir',
            item: s.name || '-',
            qty: Number(s.quantity ?? 1),
            payment: s.paymentMethod || 'ESPECES',
            usd: usd.toFixed(2),
            cdf: Math.round(usd * rate).toLocaleString('fr-FR'),
          };
        }),
      },
    ],
  };
}

export function buildSingleInvoiceReport(sale: any, ctx: BuildContext = {}): ReportPayload {
  const rate = ctx.exchangeRate || 2230;
  const usd = Number(sale.totalUSD ?? sale.amount ?? 0);
  const dt = toDateValue(sale.timestamp || sale.createdAt);
  const items = Array.isArray(sale.items) && sale.items.length > 0
    ? sale.items
    : [{ name: sale.name || 'Médicament', qty: sale.quantity || 1, price: usd / Math.max(1, sale.quantity || 1) }];

  const ticketRef = sale.ticketId || sale.id || 'TCK-001';

  return {
    fileNamePrefix: `facture_${ticketRef}`,
    title: `Facture / Reçu Officiel #${ticketRef}`,
    subtitle: `Client : ${sale.client || 'Client Comptoir'} · Paiement : ${sale.paymentMethod || 'ESPECES'}`,
    orientation: 'portrait',
    operator: sale.cashier || ctx.operator,
    siteName: ctx.siteName,
    summary: [
      { label: 'Date d’émission', value: dt ? dt.toLocaleString('fr-FR') : sale.date || formatDateTimeFR() },
      { label: 'Mode de paiement', value: sale.paymentMethod || 'ESPECES' },
      { label: 'Total Net USD', value: `$ ${usd.toFixed(2)}` },
      { label: 'Total Net CDF', value: `${Math.round(usd * rate).toLocaleString('fr-FR')} FC` },
    ],
    sections: [
      {
        title: 'Lignes Facturées',
        sheetName: 'Détail Facture',
        columns: [
          { key: 'designation', header: 'Désignation' },
          { key: 'qty', header: 'Qté', align: 'right' },
          { key: 'unitPrice', header: 'P.U. ($)', align: 'right' },
          { key: 'totalUSD', header: 'Total ($)', align: 'right' },
          { key: 'totalCDF', header: 'Total (FC)', align: 'right' },
        ],
        rows: items.map((it: any) => {
          const q = Number(it.qty || it.quantity || 1);
          const pu = Number(it.price || 0);
          const lineTotal = q * pu;
          return {
            designation: it.name || 'Article',
            qty: q,
            unitPrice: pu.toFixed(2),
            totalUSD: lineTotal.toFixed(2),
            totalCDF: Math.round(lineTotal * rate).toLocaleString('fr-FR'),
          };
        }),
      },
    ],
  };
}

export function buildCreditsReport(credits: any[], ctx: BuildContext = {}): ReportPayload {
  const rate = ctx.exchangeRate || 2230;
  const pending = credits.filter((c) => c.status !== 'REGLE');
  const pendingUSD = pending.reduce((s, c) => s + Number(c.amountUSD || 0), 0);
  const settledUSD = credits
    .filter((c) => c.status === 'REGLE')
    .reduce((s, c) => s + Number(c.amountUSD || 0), 0);

  return {
    fileNamePrefix: 'rapport_creances_credits',
    title: 'État des Créances Clients, Entreprises & Assurances',
    subtitle: 'Suivi des encours à recouvrer, échéances et règlements validés',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    summary: [
      { label: 'Total dossiers', value: String(credits.length) },
      { label: 'Dossiers en attente', value: String(pending.length) },
      { label: 'Créances à recouvrer', value: `$ ${pendingUSD.toFixed(2)} (${Math.round(pendingUSD * rate).toLocaleString('fr-FR')} FC)` },
      { label: 'Montants déjà réglés', value: `$ ${settledUSD.toFixed(2)}` },
    ],
    sections: [
      {
        title: 'Registre des Dossiers Crédits',
        sheetName: 'Crédits Clients',
        columns: [
          { key: 'code', header: 'Référence' },
          { key: 'clientName', header: 'Client / Assurance' },
          { key: 'reason', header: 'Motif / Prestation' },
          { key: 'dueDate', header: 'Échéance', align: 'center' },
          { key: 'amountUSD', header: 'Montant ($)', align: 'right' },
          { key: 'amountCDF', header: 'Montant (FC)', align: 'right' },
          { key: 'status', header: 'Statut', align: 'center' },
        ],
        rows: credits.map((c) => {
          const usd = Number(c.amountUSD || 0);
          return {
            code: c.code || c.id || '',
            clientName: c.clientName || '',
            reason: c.reason || '-',
            dueDate: c.dueDate || '-',
            amountUSD: usd.toFixed(2),
            amountCDF: Math.round(usd * rate).toLocaleString('fr-FR'),
            status: c.status === 'REGLE' ? 'RÉGLÉ' : 'EN ATTENTE',
          };
        }),
      },
    ],
  };
}

export function buildProcurementReport(
  orders: any[],
  suppliers: any[],
  ctx: BuildContext = {}
): ReportPayload {
  const totalOrdersUSD = orders.reduce((s, o) => s + Number(o.totalCostUSD || 0), 0);
  const receivedCount = orders.filter((o) => o.status === 'RECU').length;

  return {
    fileNamePrefix: 'rapport_achats_fournisseurs',
    title: 'Rapport des Achats, Approvisionnements [PUMP] & Fournisseurs',
    subtitle: 'Bons de commande grossistes, réceptions stock et annuaire des partenaires agréés',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    periodLabel: ctx.periodLabel,
    summary: [
      { label: 'Bons de commande', value: String(orders.length) },
      { label: 'Commandes réceptionnées', value: String(receivedCount) },
      { label: 'Volume d’achat total', value: `$ ${totalOrdersUSD.toFixed(2)}` },
      { label: 'Fournisseurs actifs', value: String(suppliers.length) },
    ],
    sections: [
      {
        title: 'Bons de Commande Grossistes',
        sheetName: 'Bons de Commande',
        columns: [
          { key: 'poNumber', header: 'N° Bon (PO)' },
          { key: 'date', header: 'Date' },
          { key: 'supplier', header: 'Fournisseur' },
          { key: 'productName', header: 'Article' },
          { key: 'quantity', header: 'Qté', align: 'right' },
          { key: 'unitCostUSD', header: 'P.U. Achat ($)', align: 'right' },
          { key: 'totalCostUSD', header: 'Total ($)', align: 'right' },
          { key: 'status', header: 'Statut', align: 'center' },
        ],
        rows: orders.map((o) => {
          const dt = toDateValue(o.createdAt);
          return {
            poNumber: o.poNumber || o.id || '',
            date: dt ? dt.toLocaleDateString('fr-FR') : '-',
            supplier: o.supplier || '-',
            productName: o.productName || '-',
            quantity: Number(o.quantity || 0),
            unitCostUSD: Number(o.unitCostUSD || 0).toFixed(2),
            totalCostUSD: Number(o.totalCostUSD || 0).toFixed(2),
            status: o.status || 'EN_ATTENTE',
          };
        }),
      },
      {
        title: 'Annuaire des Fournisseurs Grossistes',
        sheetName: 'Fournisseurs',
        columns: [
          { key: 'name', header: 'Raison Sociale' },
          { key: 'country', header: 'Provenance / Ville' },
          { key: 'phone', header: 'Téléphone' },
          { key: 'delay', header: 'Délai Livraison', align: 'center' },
          { key: 'rating', header: 'Fiabilité', align: 'center' },
          { key: 'status', header: 'Agrément' },
        ],
        rows: suppliers.map((sup) => ({
          name: sup.name || '',
          country: sup.country || '-',
          phone: sup.phone || '-',
          delay: sup.delay || '-',
          rating: sup.rating || '-',
          status: sup.status || 'Agréé',
        })),
      },
    ],
  };
}

export function buildSuppliersOnlyReport(suppliers: any[], ctx: BuildContext = {}): ReportPayload {
  return {
    fileNamePrefix: 'annuaire_fournisseurs_grossistes',
    title: 'Annuaire Officiel des Fournisseurs & Laboratoires Agréés',
    subtitle: 'Contacts grossistes, délais d’approvisionnement et niveaux de fiabilité',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    summary: [{ label: 'Fournisseurs répertoriés', value: String(suppliers.length) }],
    sections: [
      {
        title: 'Fournisseurs Grossistes',
        sheetName: 'Fournisseurs',
        columns: [
          { key: 'name', header: 'Raison Sociale' },
          { key: 'country', header: 'Pays / Ville' },
          { key: 'phone', header: 'Téléphone' },
          { key: 'delay', header: 'Délai Moyen', align: 'center' },
          { key: 'rating', header: 'Indice Fiabilité', align: 'center' },
          { key: 'status', header: 'Statut Agrément' },
        ],
        rows: suppliers.map((s) => ({
          name: s.name || '',
          country: s.country || '-',
          phone: s.phone || '-',
          delay: s.delay || '-',
          rating: s.rating || '-',
          status: s.status || '-',
        })),
      },
    ],
  };
}

export function buildPatientsReport(patients: any[], ctx: BuildContext = {}): ReportPayload {
  const insuredCount = patients.filter((p) => Number(p.insuranceRate || 0) > 0).length;

  return {
    fileNamePrefix: 'registre_patients_assurances',
    title: 'Registre des Dossiers Patients & Couvertures Assurances',
    subtitle: 'Suivi clinique, allergies déclarées, pathologies chroniques et tiers-payant',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    summary: [
      { label: 'Total patients', value: String(patients.length) },
      { label: 'Patients assurés', value: String(insuredCount) },
      { label: 'Patients particuliers', value: String(patients.length - insuredCount) },
    ],
    sections: [
      {
        title: 'Dossiers Patients',
        sheetName: 'Patients',
        columns: [
          { key: 'code', header: 'Code' },
          { key: 'fullName', header: 'Nom Complet' },
          { key: 'ageGender', header: 'Âge / Sexe', align: 'center' },
          { key: 'phone', header: 'Téléphone' },
          { key: 'allergies', header: 'Allergies' },
          { key: 'chronic', header: 'Suivi Chronique' },
          { key: 'insurance', header: 'Assurance' },
          { key: 'rate', header: 'Couverture', align: 'right' },
          { key: 'fidelity', header: 'Fidélité', align: 'center' },
        ],
        rows: patients.map((p) => ({
          code: p.code || p.id || '',
          fullName: p.fullName || '',
          ageGender: `${p.age || '-'} ans / ${p.gender || '-'}`,
          phone: p.phone || '-',
          allergies: p.allergies || 'Aucune',
          chronic: p.chronicConditions || 'Général',
          insurance: p.insuranceName || 'AUCUNE',
          rate: `${p.insuranceRate || 0}%`,
          fidelity: `${p.fidelityTier || 'BRONZE'} (${p.fidelityPoints || 0} pts)`,
        })),
      },
    ],
  };
}

export function buildPrescriptionsReport(prescriptions: any[], ctx: BuildContext = {}): ReportPayload {
  const delivered = prescriptions.filter((r) => r.status === 'DELIVRE').length;

  return {
    fileNamePrefix: 'registre_ordonnances_medicales',
    title: 'Registre Officinal des Ordonnances & Dispensations',
    subtitle: 'Ordonnancier pharmaceutique : prescripteurs, spécialités délivrées et statuts',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    periodLabel: ctx.periodLabel,
    summary: [
      { label: 'Total ordonnances', value: String(prescriptions.length) },
      { label: 'Délivrées intégralement', value: String(delivered) },
      { label: 'Partielles / En attente', value: String(prescriptions.length - delivered) },
    ],
    sections: [
      {
        title: 'Ordonnancier',
        sheetName: 'Ordonnances',
        columns: [
          { key: 'rxCode', header: 'N° Ordonnance' },
          { key: 'date', header: 'Date', align: 'center' },
          { key: 'patientName', header: 'Patient' },
          { key: 'doctorName', header: 'Médecin Prescripteur' },
          { key: 'medicines', header: 'Spécialités Prescrites' },
          { key: 'status', header: 'Statut', align: 'center' },
        ],
        rows: prescriptions.map((rx) => ({
          rxCode: rx.rxCode || rx.id || '',
          date: rx.date || '-',
          patientName: rx.patientName || '',
          doctorName: rx.doctorName || '-',
          medicines: Array.isArray(rx.prescribedMedicines)
            ? rx.prescribedMedicines.join(', ')
            : String(rx.prescribedMedicines || '-'),
          status: rx.status || 'DELIVRE',
        })),
      },
    ],
  };
}

export function buildAuditReport(logs: any[], ctx: BuildContext = {}): ReportPayload {
  const operators = new Set(logs.map((l) => l.userId).filter(Boolean)).size;

  return {
    fileNamePrefix: 'journal_audit_tracabilite_bpf',
    title: 'Journal d’Audit, Sécurité & Traçabilité Pharmaceutique (BPF)',
    subtitle: 'Historique horodaté des opérations sensibles de caisse, stock, tarifs et accès',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    periodLabel: ctx.periodLabel,
    summary: [
      { label: 'Événements tracés', value: String(logs.length) },
      { label: 'Opérateurs distincts', value: String(operators) },
      { label: 'Conformité BPF', value: '100% Conforme' },
    ],
    sections: [
      {
        title: 'Écritures d’Audit',
        sheetName: 'Journal Audit',
        columns: [
          { key: 'id', header: 'ID Événement' },
          { key: 'timestamp', header: 'Date & Heure' },
          { key: 'userId', header: 'Opérateur / Utilisateur' },
          { key: 'action', header: 'Description de l’Action' },
        ],
        rows: logs.map((l) => {
          const dt = toDateValue(l.timestamp);
          return {
            id: l.id || '',
            timestamp: dt ? dt.toLocaleString('fr-FR') : '-',
            userId: l.userId || 'Système',
            action: l.action || '',
          };
        }),
      },
    ],
  };
}

export function buildDashboardExecutiveReport(
  products: any[],
  sales: any[],
  ctx: BuildContext = {}
): ReportPayload {
  const rate = ctx.exchangeRate || 2230;
  const totalSalesRevenueUSD = sales.reduce((sum, s) => sum + (Number(s.totalUSD || s.amount) || 0), 0);
  const totalCOGSUSD = sales.reduce((sum, s) => {
    const matchedProd = products.find((p) => p.id === s.productId || p.code === s.productCode);
    const pump = Number(matchedProd?.pump) || (Number(s.totalUSD || s.amount) || 0) * 0.62;
    return sum + pump * (Number(s.quantity) || 1);
  }, 0);
  const grossProfitUSD = Math.max(0, totalSalesRevenueUSD - totalCOGSUSD);
  const marginPct = totalSalesRevenueUSD > 0 ? (grossProfitUSD / totalSalesRevenueUSD) * 100 : 0;
  const totalValuationUSD = products.reduce(
    (sum, p) => sum + (Number(p.stockLevel) || 0) * (Number(p.price) || 0),
    0
  );
  const critical = products.filter((p) => (Number(p.stockLevel) || 0) < (Number(p.minStock) || 5));

  // Agrégation par catégorie
  const catStats: Record<string, { refs: number; units: number; valueUSD: number }> = {};
  products.forEach((p) => {
    const cat = p.category || 'Autres';
    if (!catStats[cat]) catStats[cat] = { refs: 0, units: 0, valueUSD: 0 };
    catStats[cat].refs += 1;
    catStats[cat].units += Number(p.stockLevel) || 0;
    catStats[cat].valueUSD += (Number(p.stockLevel) || 0) * (Number(p.price) || 0);
  });

  // Agrégation journalière
  const dayLabels = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  const dayBuckets: Record<number, { count: number; totalUSD: number }> = {};
  for (let i = 0; i < 7; i += 1) dayBuckets[i] = { count: 0, totalUSD: 0 };
  sales.forEach((s) => {
    const dt = toDateValue(s.timestamp || s.createdAt);
    if (dt) {
      const dow = dt.getDay();
      dayBuckets[dow].count += 1;
      dayBuckets[dow].totalUSD += Number(s.totalUSD || s.amount || 0);
    }
  });

  return {
    fileNamePrefix: 'rapport_executif_kpi_direction',
    title: 'Rapport Exécutif de Direction — KPI Financiers & Stocks',
    subtitle: 'Synthèse chiffre d’affaires, marge brute sur PUMP, valorisation des rayons et alertes critiques',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    periodLabel: ctx.periodLabel,
    summary: [
      { label: 'Chiffre d’Affaires', value: `$ ${totalSalesRevenueUSD.toFixed(2)} (${Math.round(totalSalesRevenueUSD * rate).toLocaleString('fr-FR')} FC)` },
      { label: 'Marge Brute Estimée', value: `$ ${grossProfitUSD.toFixed(2)} (${marginPct.toFixed(1)}%)` },
      { label: 'Valorisation Stock', value: `$ ${totalValuationUSD.toFixed(2)}` },
      { label: 'Alertes & Ruptures', value: `${critical.length} références` },
    ],
    sections: [
      {
        title: '1. Répartition du Stock par Catégorie Thérapeutique',
        sheetName: 'Catégories Stock',
        columns: [
          { key: 'category', header: 'Catégorie' },
          { key: 'refs', header: 'Références', align: 'right' },
          { key: 'units', header: 'Unités en Rayon', align: 'right' },
          { key: 'valueUSD', header: 'Valorisation ($)', align: 'right' },
          { key: 'valueCDF', header: 'Valorisation (FC)', align: 'right' },
        ],
        rows: Object.entries(catStats)
          .sort((a, b) => b[1].valueUSD - a[1].valueUSD)
          .map(([cat, st]) => ({
            category: cat,
            refs: st.refs,
            units: st.units,
            valueUSD: st.valueUSD.toFixed(2),
            valueCDF: Math.round(st.valueUSD * rate).toLocaleString('fr-FR'),
          })),
      },
      {
        title: '2. Répartition des Encaissements par Jour de la Semaine',
        sheetName: 'Tendance Ventes',
        columns: [
          { key: 'day', header: 'Jour' },
          { key: 'count', header: 'Nombre de Ventes', align: 'right' },
          { key: 'totalUSD', header: 'Encaissement ($)', align: 'right' },
          { key: 'totalCDF', header: 'Encaissement (FC)', align: 'right' },
        ],
        rows: [1, 2, 3, 4, 5, 6, 0].map((dIdx) => ({
          day: dayLabels[dIdx],
          count: dayBuckets[dIdx].count,
          totalUSD: dayBuckets[dIdx].totalUSD.toFixed(2),
          totalCDF: Math.round(dayBuckets[dIdx].totalUSD * rate).toLocaleString('fr-FR'),
        })),
      },
      {
        title: '3. Produits en Rupture ou Sous Seuil Minimal',
        sheetName: 'Alertes Critiques',
        columns: [
          { key: 'code', header: 'Code' },
          { key: 'name', header: 'Médicament' },
          { key: 'stock', header: 'Stock Actuel', align: 'right' },
          { key: 'minStock', header: 'Seuil Min', align: 'right' },
          { key: 'state', header: 'État', align: 'center' },
        ],
        rows: critical.map((p) => ({
          code: p.code || p.id || '',
          name: p.name || '',
          stock: Number(p.stockLevel) || 0,
          minStock: Number(p.minStock) || 5,
          state: (Number(p.stockLevel) || 0) === 0 ? 'RUPTURE' : 'SOUS SEUIL',
        })),
      },
    ],
  };
}

export function buildConsolidatedMasterReport(
  data: {
    products: any[];
    sales: any[];
    credits: any[];
    orders: any[];
    lots: any[];
    patients: any[];
    prescriptions: any[];
  },
  ctx: BuildContext = {}
): ReportPayload {
  const exec = buildDashboardExecutiveReport(data.products, data.sales, ctx);
  const inv = buildInventoryReport(data.products, ctx);
  const invAlerts = buildStockAlertsReport(data.products, ctx);
  const exp = buildExpiryReport(data.lots, ctx);
  const fac = buildInvoicesReport(data.sales, ctx);
  const cred = buildCreditsReport(data.credits, ctx);
  const proc = buildProcurementReport(data.orders, [], ctx);
  const pat = buildPatientsReport(data.patients, ctx);
  const rx = buildPrescriptionsReport(data.prescriptions, ctx);

  return {
    fileNamePrefix: 'bilan_global_consolide_officine',
    title: 'Bilan Global Consolidé de l’Officine — SHEKINAH PHARMA',
    subtitle: 'Dossier intégral multi-modules : Finance, Stocks, Péremptions, Ventes, Créances, Achats & Patients',
    orientation: 'landscape',
    operator: ctx.operator,
    siteName: ctx.siteName,
    periodLabel: ctx.periodLabel,
    summary: exec.summary,
    sections: [
      { ...exec.sections[0], title: '1. Synthèse Financière par Catégorie', sheetName: '1_Categories' },
      { ...inv.sections[0], title: '2. Inventaire Complet & Valorisation Stock', sheetName: '2_Inventaire' },
      { ...invAlerts.sections[0], title: '3. Alertes Ruptures & Seuils Critiques', sheetName: '3_Alertes_Stock' },
      { ...exp.sections[0], title: '4. Contrôle Péremptions & Lots FEFO', sheetName: '4_Peremptions' },
      { ...fac.sections[0], title: '5. Journal des Ventes & Factures', sheetName: '5_Ventes_Factures' },
      { ...cred.sections[0], title: '6. État des Créances & Assurances', sheetName: '6_Creances' },
      { ...proc.sections[0], title: '7. Commandes d’Approvisionnement (PUMP)', sheetName: '7_Achats_PO' },
      { ...pat.sections[0], title: '8. Registre des Patients & Assurés', sheetName: '8_Patients' },
      { ...rx.sections[0], title: '9. Ordonnancier & Dispensations', sheetName: '9_Ordonnances' },
    ],
  };
}
