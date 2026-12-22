import path from "node:path";
import { existsSync } from "node:fs";
import { createWorker, type Worker } from "tesseract.js";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { UPLOADS_DIR } from "../lib/paths.js";

export interface OcrParsed {
  amount?: number;
  currency?: string;
  date?: string;
  vendor?: string;
}

export interface OcrResult {
  rawText: string;
  parsed: OcrParsed;
  engine: "tesseract.js";
  confidence: number;
}

export interface OcrFailure {
  error: string;
}

let worker: Worker | null = null;
let workerInit: Promise<Worker> | null = null;

async function getWorker(): Promise<Worker> {
  if (worker) return worker;
  if (!workerInit) {
    const langPath = process.env.OCR_LANG_PATH;
    workerInit = createWorker("eng", 1, langPath ? { langPath } : {})
      .then((w) => {
        worker = w;
        return w;
      })
      .catch((err) => {
        workerInit = null;
        throw err;
      });
  }
  return workerInit;
}

process.on("exit", () => {
  void worker?.terminate();
});

const SYMBOL_CURRENCY: Record<string, string> = {
  "₹": "INR",
  $: "USD",
  "€": "EUR",
  "£": "GBP",
};

const WORD_CURRENCY: Record<string, string> = {
  INR: "INR",
  RS: "INR",
  USD: "USD",
  EUR: "EUR",
  GBP: "GBP",
};

const NUM = String.raw`\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`;
const MONEY_RE = new RegExp(
  `([₹$€£])\\s*(${NUM})|(${NUM})\\s*\\b(INR|RS\\.?|USD|EUR|GBP)\\b|\\b(INR|RS\\.?|USD|EUR|GBP)\\s*(${NUM})`,
  "gi"
);
const TOP_KEYWORD_RE = /\b(total|amount\s*due|amount|payable|due|net\s*pay|net\s*amount|net|grand)\b/i;
const SUBTOTAL_KEYWORD_RE = /\bsub[\s-]*total\b/i;
const LOW_KEYWORD_RE = /\b(invoice|receipt|bill)\b/i;
const SUBTOTAL_STRIP_RE = /\bsub[\s-]*total\b/gi;
const REFERENCE_LABEL_RE = /\b(invoice|receipt|bill|order|gst|tax|gstin|pan|cin|hsn)\s*(no|number|num|#)\b/i;
const REFERENCE_TOKEN_RE = /\b[A-Z]{2,10}[-/][0-9][0-9A-Z-]*\b/i;
const GSTIN_TOKEN_RE = /\bGSTIN\s*[:#\-]?\s*[0-9A-Z]{13,}\b/i;
const BARE_NUMBER_RE = new RegExp(String.raw`\b(${NUM})\b`, "g");

function moneyToNumber(raw: string): number {
  return Number(raw.replace(/,/g, ""));
}

interface MoneyMatch {
  amount: number;
  currency: string;
}

interface RawMoneyMatch extends MoneyMatch {
  symbol: boolean;
}

function extractMoney(line: string): RawMoneyMatch[] {
  const out: RawMoneyMatch[] = [];
  for (const m of line.matchAll(MONEY_RE)) {
    if (m[1]) {
      out.push({ amount: moneyToNumber(m[2]), currency: SYMBOL_CURRENCY[m[1]], symbol: true });
    } else if (m[3]) {
      const word = m[4].toUpperCase().replace(".", "");
      out.push({ amount: moneyToNumber(m[3]), currency: WORD_CURRENCY[word] ?? "INR", symbol: false });
    } else if (m[5]) {
      const word = m[5].toUpperCase().replace(".", "");
      out.push({ amount: moneyToNumber(m[6]), currency: WORD_CURRENCY[word] ?? "INR", symbol: false });
    }
  }
  return out;
}

function toMoneyMatch(m: RawMoneyMatch): MoneyMatch {
  return { amount: m.amount, currency: m.currency };
}

function isReferenceLine(line: string): boolean {
  return (
    REFERENCE_LABEL_RE.test(line) ||
    REFERENCE_TOKEN_RE.test(line) ||
    GSTIN_TOKEN_RE.test(line)
  );
}

function keywordTier(line: string): number {
  if (TOP_KEYWORD_RE.test(line.replace(SUBTOTAL_STRIP_RE, " "))) return 3;
  if (SUBTOTAL_KEYWORD_RE.test(line)) return 2;
  if (LOW_KEYWORD_RE.test(line)) return 1;
  return 0;
}

export function parseAmount(text: string): MoneyMatch | undefined {
  const lines = text.split(/\r?\n/);
  const candidates: MoneyMatch[][] = [[], [], [], []];
  for (const line of lines) {
    if (isReferenceLine(line)) continue;
    const tier = keywordTier(line);
    if (tier === 0) continue;
    for (const m of extractMoney(line)) candidates[tier].push(toMoneyMatch(m));
    for (const m of line.matchAll(BARE_NUMBER_RE)) {
      candidates[tier].push({ amount: moneyToNumber(m[1]), currency: "INR" });
    }
  }
  for (let tier = 3; tier >= 1; tier -= 1) {
    if (candidates[tier].length > 0) {
      return candidates[tier].reduce((best, m) => (m.amount > best.amount ? m : best));
    }
  }

  for (const line of lines) {
    if (isReferenceLine(line)) continue;
    const matches = extractMoney(line).filter((m) => !m.symbol);
    if (matches.length > 0) return toMoneyMatch(matches[0]);
  }

  for (const line of lines) {
    if (isReferenceLine(line)) continue;
    if (!/[₹$€£]/.test(line)) continue;
    const matches = extractMoney(line);
    if (matches.length > 0) return toMoneyMatch(matches[0]);
  }
  return undefined;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const DATE_RE =
  /\b(\d{4})-(\d{1,2})-(\d{1,2})\b|\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b|\b(\d{1,2})\s*([A-Za-z]{3,9})\.?,?\s*(\d{4})\b/g;

export function parseDate(text: string): string | undefined {
  for (const m of text.matchAll(DATE_RE)) {
    let day: number;
    let month: number;
    let year: number;
    if (m[1]) {
      year = Number(m[1]);
      month = Number(m[2]);
      day = Number(m[3]);
    } else if (m[4]) {
      day = Number(m[4]);
      month = Number(m[5]);
      year = Number(m[6]);
      if (year < 100) year += 2000;
    } else {
      day = Number(m[7]);
      month = MONTHS[m[8].slice(0, 3).toLowerCase()];
      year = Number(m[9]);
      if (!month) continue;
    }
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    const iso = new Date(Date.UTC(year, month - 1, day));
    if (
      iso.getUTCFullYear() !== year ||
      iso.getUTCMonth() !== month - 1 ||
      iso.getUTCDate() !== day
    ) {
      continue;
    }
    return iso.toISOString();
  }
  return undefined;
}

export function parseVendor(text: string): string | undefined {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^[\d\s.,;:/\-()#₹$€£+%]+$/.test(line)) continue;
    return line.slice(0, 80).trim();
  }
  return undefined;
}

export function parseOcrText(text: string): OcrParsed {
  const parsed: OcrParsed = {};
  const amount = parseAmount(text);
  if (amount) {
    parsed.amount = amount.amount;
    parsed.currency = amount.currency;
  }
  const date = parseDate(text);
  if (date) parsed.date = date;
  const vendor = parseVendor(text);
  if (vendor) parsed.vendor = vendor;
  return parsed;
}

export async function runOcrOnReceipt(receiptId: string): Promise<void> {
  try {
    const receipt = await prisma.receipt.findUnique({ where: { id: receiptId } });
    if (!receipt) throw new Error("Receipt not found");

    const root = path.resolve(UPLOADS_DIR);
    const absolutePath = path.resolve(root, receipt.filePath);
    if (!absolutePath.startsWith(root + path.sep) || !existsSync(absolutePath)) {
      throw new Error("Receipt file not found");
    }

    const engine = await getWorker();
    const { data } = await engine.recognize(absolutePath);
    const text = data?.text ?? "";

    const result: OcrResult = {
      rawText: text.slice(0, 4000),
      parsed: parseOcrText(text),
      engine: "tesseract.js",
      confidence: data?.confidence ?? 0,
    };

    await prisma.receipt.update({
      where: { id: receiptId },
      data: { ocrStatus: "done", ocrData: result as unknown as Prisma.InputJsonValue },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const failure: OcrFailure = { error: message };
    await prisma.receipt
      .update({
        where: { id: receiptId },
        data: { ocrStatus: "failed", ocrData: failure as unknown as Prisma.InputJsonValue },
      })
      .catch(() => undefined);
  }
}