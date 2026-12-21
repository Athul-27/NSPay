import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

export interface ExportRow {
  id: string;
  title: string;
  type: string;
  department: string;
  amount: number;
  currency: string;
  amountInr: number;
  status: string;
  projectId: string | null;
  createdAt: Date;
  createdBy: string;
}

export async function buildXlsx(rows: ExportRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Purchase Requests");
  ws.columns = [
    { header: "ID", key: "id", width: 26 },
    { header: "Title", key: "title", width: 40 },
    { header: "Type", key: "type", width: 12 },
    { header: "Department", key: "department", width: 16 },
    { header: "Amount", key: "amount", width: 14 },
    { header: "Currency", key: "currency", width: 10 },
    { header: "Amount (INR)", key: "amountInr", width: 14 },
    { header: "Status", key: "status", width: 12 },
    { header: "Project", key: "projectId", width: 16 },
    { header: "Requested By", key: "createdBy", width: 20 },
    { header: "Created", key: "createdAt", width: 22 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(r);
  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function buildPdf(rows: ExportRow[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 36 });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });

  doc.fontSize(16).text("Purchase Requests Report", { continued: false });
  doc.moveDown(0.5);
  doc.fontSize(9).fillColor("#666666").text(`Generated: ${new Date().toISOString()}  ·  ${rows.length} request(s)`);
  doc.moveDown(0.8);
  doc.fillColor("#000000");

  const cols = [
    { label: "Title", width: 170 },
    { label: "Type", width: 60 },
    { label: "Department", width: 80 },
    { label: "Amount", width: 80 },
    { label: "INR", width: 70 },
    { label: "Status", width: 65 },
    { label: "Project", width: 70 },
    { label: "Requested By", width: 90 },
  ];

  const drawHeader = () => {
    const y = doc.y;
    doc.fontSize(9).fillColor("#ffffff");
    let x = doc.page.margins.left;
    for (const c of cols) {
      doc.rect(x, y - 2, c.width, 16).fill("#b91c1c");
      doc.text(c.label, x + 4, y + 2, { width: c.width - 8 });
      x += c.width;
    }
    doc.fillColor("#000000").moveDown(0.4);
  };

  drawHeader();
  doc.fontSize(8);
  for (const r of rows) {
    if (doc.y > doc.page.height - 60) {
      doc.addPage();
      drawHeader();
      doc.fontSize(8);
    }
    const y = doc.y;
    let x = doc.page.margins.left;
    const values = [
      r.title.slice(0, 40),
      r.type,
      r.department,
      `${r.amount.toLocaleString()} ${r.currency}`,
      r.amountInr.toLocaleString("en-IN"),
      r.status,
      r.projectId ?? "-",
      r.createdBy,
    ];
    for (let i = 0; i < cols.length; i++) {
      doc.text(values[i], x + 4, y + 2, { width: cols[i].width - 8, height: 24 });
      x += cols[i].width;
    }
    doc.y = y + 26;
    doc.moveDown(0.2);
  }

  doc.end();
  return done;
}