import { Prisma } from "@prisma/client";

function isDecimal(value: unknown): value is Prisma.Decimal {
  return value instanceof Prisma.Decimal;
}

function mapValues(value: unknown): unknown {
  if (isDecimal(value)) return Number(value.toString());
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(mapValues);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key] = mapValues(v);
    }
    return out;
  }
  return value;
}

export function normalize<T>(value: T): T {
  return mapValues(value) as T;
}