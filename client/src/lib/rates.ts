export const RATES_TO_INR: Record<string, number> = {
  INR: 1,
  USD: 83.33,
  EUR: 90.09,
  GBP: 105.83,
  JPY: 0.08,
  SGD: 64.94,
  AED: 22.68,
  AUD: 65.15,
  CAD: 68.49,
};

export const CURRENCIES = Object.keys(RATES_TO_INR);

export function toInr(amount: number, currency: string): number {
  const rate = RATES_TO_INR[currency.toUpperCase()];
  if (rate === undefined) return amount;
  return Math.round(amount * rate * 100) / 100;
}

export function fmtMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(currency.toUpperCase() === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toLocaleString()} ${currency}`;
  }
}
