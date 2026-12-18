export const RATES_TO_USD: Record<string, number> = {
  USD: 1,
  INR: 0.012,
  EUR: 1.08,
  GBP: 1.27,
  JPY: 0.0067,
  SGD: 0.78,
  AED: 0.27,
  AUD: 0.66,
  CAD: 0.73,
};

export const CURRENCIES = Object.keys(RATES_TO_USD);

export function toUsd(amount: number, currency: string): number {
  const rate = RATES_TO_USD[currency.toUpperCase()];
  if (rate === undefined) return amount;
  return Math.round(amount * rate * 100) / 100;
}

export function fmtMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toLocaleString()} ${currency}`;
  }
}