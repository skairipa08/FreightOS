import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

export interface FinanceExportTable {
  title: string;
  organizationName: string;
  periodLabel: string;
  currency: string;
  coverageLabel: string;
  methodology: string;
  disclaimer: string;
  sourceReferences: string[];
  columns: { key: string; header: string; width?: number }[];
  rows: Record<string, string | number | null>[];
}

export async function buildFinanceExcelBuffer(table: FinanceExportTable): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FreightOS Finance Intelligence Center';
  wb.created = new Date();

  const meta = wb.addWorksheet('Metodoloji');
  meta.columns = [
    { header: 'Alan', key: 'k', width: 28 },
    { header: 'Değer', key: 'v', width: 80 },
  ];
  meta.addRows([
    { k: 'Rapor', v: table.title },
    { k: 'Şirket', v: table.organizationName },
    { k: 'Dönem', v: table.periodLabel },
    { k: 'Para Birimi', v: table.currency },
    { k: 'Finansal Kapsam', v: table.coverageLabel },
    { k: 'Hesaplama Metodolojisi', v: table.methodology },
    { k: 'Uyarı / Ayrım', v: table.disclaimer },
    { k: 'Oluşturulma (UTC)', v: new Date().toISOString() },
    { k: 'Kaynak Referansları', v: table.sourceReferences.join('; ') || 'Kayıt yok' },
  ]);
  meta.getRow(1).font = { bold: true };

  const ws = wb.addWorksheet('Veriler');
  ws.columns = table.columns.map(c => ({ header: c.header, key: c.key, width: c.width ?? 18 }));
  for (const row of table.rows) {
    ws.addRow(table.columns.reduce<Record<string, string | number>>((acc, col) => {
      const val = row[col.key];
      acc[col.key] = val === null || val === undefined ? 'UNAVAILABLE' : val;
      return acc;
    }, {}));
  }
  ws.getRow(1).font = { bold: true };
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

function asciiSafe(text: string): string {
  return text
    .replaceAll('ğ', 'g').replaceAll('Ğ', 'G')
    .replaceAll('ş', 's').replaceAll('Ş', 'S')
    .replaceAll('ı', 'i').replaceAll('İ', 'I')
    .replaceAll('ç', 'c').replaceAll('Ç', 'C')
    .replaceAll('ö', 'o').replaceAll('Ö', 'O')
    .replaceAll('ü', 'u').replaceAll('Ü', 'U')
    .replaceAll('→', '->').replaceAll('·', '|').replaceAll('—', '-');
}

export async function buildFinancePdfBuffer(table: FinanceExportTable): Promise<Buffer> {
  return new Promise((resolvePromise, rejectPromise) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4', layout: 'landscape' });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolvePromise(Buffer.concat(chunks)));
    doc.on('error', rejectPromise);

    doc.fontSize(16).text(asciiSafe(table.title));
    doc.moveDown(0.3);
    doc.fontSize(9).fillColor('#334155');
    doc.text(asciiSafe(`Sirket: ${table.organizationName} | Donem: ${table.periodLabel} | Para Birimi: ${table.currency}`));
    doc.text(asciiSafe(`Kapsam: ${table.coverageLabel} | Olusturulma (UTC): ${new Date().toISOString()}`));
    doc.text(asciiSafe(`Metodoloji: ${table.methodology}`));
    doc.text(asciiSafe(`Not: ${table.disclaimer}`));
    doc.moveDown(0.7);

    const cols = table.columns.slice(0, 9);
    const colWidth = Math.floor((doc.page.width - 80) / Math.max(1, cols.length));
    const startX = 40;

    doc.fillColor('#0f172a').fontSize(8);
    let y = doc.y;
    cols.forEach((c, i) => {
      doc.text(asciiSafe(c.header), startX + i * colWidth, y, { width: colWidth - 4, continued: false });
    });
    y += 16;
    doc.moveTo(startX, y - 3).lineTo(startX + cols.length * colWidth, y - 3).stroke('#94a3b8');

    for (const row of table.rows.slice(0, 200)) {
      if (y > doc.page.height - 50) {
        doc.addPage();
        y = 40;
      }
      cols.forEach((c, i) => {
        const val = row[c.key];
        doc.text(asciiSafe(val === null || val === undefined ? 'UNAVAILABLE' : String(val)), startX + i * colWidth, y, { width: colWidth - 4, lineBreak: false });
      });
      y += 14;
    }

    if (table.sourceReferences.length > 0) {
      doc.moveDown(1);
      doc.fontSize(7).fillColor('#475569').text(asciiSafe(`Kaynaklar: ${table.sourceReferences.slice(0, 12).join(', ')}`));
    }

    doc.end();
  });
}
