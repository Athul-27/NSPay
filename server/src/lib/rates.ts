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

export const SUPPORTED_CURRENCIES = Object.keys(RATES_TO_USD);

export function toUsd(amount: number, currency: string): number {
  const rate = RATES_TO_USD[currency.toUpperCase()];
  if (rate === undefined) {
    throw new Error(`Unsupported currency: ${currency}`);
  }
  return Math.round(amount * rate * 100) / 100;
}

export function convert(amount: number, from: string, to: string): number {
  return Math.round((toUsd(amount, from) / (RATES_TO_USD[to.toUpperCase()] as number)) * 100) / 100;
}