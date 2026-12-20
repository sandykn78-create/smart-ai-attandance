import { jsPDF } from 'jspdf';

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsvReport(
  filename: string,
  headers: string[],
  rows: Array<Array<unknown>>
): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function downloadPdfReport(params: {
  filename: string;
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<unknown>>;
}): void {
  const { filename, title, subtitle, headers, rows } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(title, 40, 44);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`${subtitle} · Generated ${new Date().toLocaleString()}`, 40, 62);

  doc.setDrawColor(203, 213, 225);
  doc.line(40, 74, 800, 74);

  const startX = 40;
  let y = 96;
  const colWidth = Math.floor(760 / Math.max(1, headers.length));
  const cellTextWidth = Math.max(36, colWidth - 8);
  const lineHeight = 11;

  const drawHeader = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    const wrappedHeaders = headers.map((h) =>
      doc.splitTextToSize(String(h), cellTextWidth) as string[]
    );
    const maxLines = Math.max(1, ...wrappedHeaders.map((lines) => lines.length));
    const headerHeight = Math.max(22, maxLines * lineHeight + 10);

    doc.setFillColor(241, 245, 249);
    doc.rect(startX, y - 14, 760, headerHeight, 'F');
    doc.setTextColor(15, 23, 42);
    wrappedHeaders.forEach((lines, idx) => {
      doc.text(lines, startX + idx * colWidth + 4, y);
    });
    y += headerHeight;
  };

  drawHeader();

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  rows.forEach((row, rowIdx) => {
    const wrappedCells = row.map((cell) => {
      const text = cell === null || cell === undefined ? '-' : String(cell);
      return doc.splitTextToSize(text, cellTextWidth) as string[];
    });
    const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
    const rowHeight = Math.max(18, maxLines * lineHeight + 6);

    if (y + rowHeight > 560) {
      doc.addPage();
      y = 50;
      drawHeader();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
    }
    if (rowIdx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(startX, y - 11, 760, rowHeight, 'F');
    }
    doc.setTextColor(30, 41, 59);
    wrappedCells.forEach((lines, idx) => {
      doc.text(lines, startX + idx * colWidth + 4, y);
    });
    y += rowHeight;
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}
