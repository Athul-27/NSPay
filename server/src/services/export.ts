import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import type { FormFieldColumn } from "../lib/dynamicForms.js";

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
  formFields?: FormFieldColumn[];
  formResponses?: Record<string, unknown> | null;
}

function collectCustomColumns(rows: ExportRow[]): FormFieldColumn[] {
  const columns: FormFieldColumn[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const field of row.formFields ?? []) {
      if (seen.has(field.key)) continue;
      seen.add(field.key);
      columns.push(field);
    }
  }
  return columns;
}

function formatCustomValue(value: unknown): string {
  if (value === null || value === undefined) return "-";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export async function buildXlsx(rows: ExportRow[]): Promise<Buffer> {
  const custom = collectCustomColumns(rows);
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
    ...custom.map((c) => ({ header: c.label, key: `form:${c.key}`, width: 20 })),
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    const responses = r.formResponses ?? {};
    const customValues: Record<string, unknown> = {};
    for (const c of custom) {
      customValues[`form:${c.key}`] = formatCustomValue(responses[c.key]);
    }
    ws.addRow({ ...r, ...customValues });
  }
  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function buildPdf(rows: ExportRow[]): Promise<Buffer> {
  const custom = collectCustomColumns(rows);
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

  const baseCols = [
    { label: "Title", width: 170 },
    { label: "Type", width: 60 },
    { label: "Department", width: 80 },
    { label: "Amount", width: 80 },
    { label: "INR", width: 70 },
    { label: "Status", width: 65 },
    { label: "Project", width: 70 },
    { label: "Requested By", width: 90 },
  ];

  let cols = baseCols;
  if (custom.length > 0) {
    const customWidth = 80;
    const baseTotal = baseCols.reduce((sum, c) => sum + c.width, 0);
    const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const fixedBudget = usableWidth - custom.length * customWidth;
    const scale = fixedBudget > 0 ? fixedBudget / baseTotal : 0.25;
    cols = [
      ...baseCols.map((c) => ({ label: c.label, width: Math.max(24, Math.round(c.width * scale)) })),
      ...custom.map((c) => ({ label: c.label, width: customWidth })),
    ];
  }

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
    const responses = r.formResponses ?? {};
    const values = [
      r.title.slice(0, 40),
      r.type,
      r.department,
      `${r.amount.toLocaleString()} ${r.currency}`,
      r.amountInr.toLocaleString("en-IN"),
      r.status,
      r.projectId ?? "-",
      r.createdBy,
      ...custom.map((c) => formatCustomValue(responses[c.key]).slice(0, 30)),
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