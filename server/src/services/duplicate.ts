export interface DuplicateInput {
  vendor: string;
  amount: number;
  date: Date | string;
}

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

export function isDuplicate(a: DuplicateInput, b: DuplicateInput): boolean {
  const vendorA = a.vendor.trim().toLowerCase();
  const vendorB = b.vendor.trim().toLowerCase();
  if (vendorA === "" || vendorA !== vendorB) return false;
  if (Math.abs(a.amount - b.amount) > 0.005) return false;
  const dateA = new Date(a.date).getTime();
  const dateB = new Date(b.date).getTime();
  if (Number.isNaN(dateA) || Number.isNaN(dateB)) return false;
  return Math.abs(dateA - dateB) <= TWO_DAYS_MS;
}

export function findDuplicates<T extends DuplicateInput>(
  items: T[],
  isSameRecord: (x: T, y: T) => boolean = (x, y) => x === y
): Array<[T, T]> {
  const pairs: Array<[T, T]> = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (isSameRecord(items[i], items[j])) continue;
      if (isDuplicate(items[i], items[j])) pairs.push([items[i], items[j]]);
    }
  }
  return pairs;
}

export interface SimilarRequestInput {
  createdById: string;
  amountUsd: number;
  title: string;
  description?: string;
}

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

function semanticTokens(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length >= 3);
}

function jaccardSimilarity(a: string, b: string): number {
  const tokensA = new Set(semanticTokens(a));
  const tokensB = new Set(semanticTokens(b));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let overlap = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) overlap += 1;
  }
  const union = tokensA.size + tokensB.size - overlap;
  return union > 0 ? overlap / union : 0;
}

export function isSimilarRequest(a: SimilarRequestInput, b: SimilarRequestInput): boolean {
  if (a.createdById !== b.createdById) return false;
  const base = Math.max(Math.abs(a.amountUsd), Math.abs(b.amountUsd), 1);
  if (Math.abs(a.amountUsd - b.amountUsd) / base > 0.01) return false;
  const titleA = normalizeTitle(a.title);
  const titleB = normalizeTitle(b.title);
  if (titleA === titleB) return true;
  if (titleA.length > 0 && titleB.length > 0 && (titleA.includes(titleB) || titleB.includes(titleA))) {
    return true;
  }
  if (jaccardSimilarity(a.title, b.title) >= 0.5) return true;
  const descriptionA = (a.description ?? "").trim();
  const descriptionB = (b.description ?? "").trim();
  if (
    descriptionA.length >= 20 &&
    descriptionB.length >= 20 &&
    jaccardSimilarity(descriptionA, descriptionB) >= 0.8
  ) {
    return true;
  }
  return false;
}

export function findDuplicateRequests<T extends SimilarRequestInput>(
  incoming: SimilarRequestInput,
  rows: T[]
): T[] {
  return rows.filter((row) => isSimilarRequest(incoming, row));
}