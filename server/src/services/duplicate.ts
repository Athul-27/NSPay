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