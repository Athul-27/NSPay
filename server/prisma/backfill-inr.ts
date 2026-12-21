import { PrismaClient } from "@prisma/client";
import { fetchRates } from "../src/lib/rates.js";

const prisma = new PrismaClient();

function rateFor(currency: string, rates: Record<string, number>): number {
  const rate = rates[currency.toUpperCase()];
  return rate === undefined ? 1 : rate;
}

function toInrSnapshot(amount: number, rate: number): number {
  return Math.round(amount * rate * 100) / 100;
}

async function main() {
  const rates = await fetchRates();

  const requests = await prisma.purchaseRequest.findMany({
    where: { OR: [{ amountInr: null }, { fxRateToInr: null }] },
    select: { id: true, amount: true, currency: true },
  });
  let requestsUpdated = 0;
  for (const row of requests) {
    const rate = rateFor(row.currency, rates);
    await prisma.purchaseRequest.update({
      where: { id: row.id },
      data: { amountInr: toInrSnapshot(Number(row.amount), rate), fxRateToInr: rate },
    });
    requestsUpdated += 1;
  }

  const reimbursements = await prisma.reimbursement.findMany({
    where: { OR: [{ amountInr: null }, { fxRateToInr: null }] },
    select: { id: true, amount: true, currency: true },
  });
  let reimbursementsUpdated = 0;
  for (const row of reimbursements) {
    const rate = rateFor(row.currency, rates);
    await prisma.reimbursement.update({
      where: { id: row.id },
      data: { amountInr: toInrSnapshot(Number(row.amount), rate), fxRateToInr: rate },
    });
    reimbursementsUpdated += 1;
  }

  const travels = await prisma.travelRequest.findMany({
    where: {
      estimatedCost: { not: null },
      OR: [{ estimatedCostInr: null }, { fxRateToInr: null }],
    },
    select: { id: true, estimatedCost: true, currency: true },
  });
  let travelsUpdated = 0;
  for (const row of travels) {
    const rate = rateFor(row.currency, rates);
    await prisma.travelRequest.update({
      where: { id: row.id },
      data: {
        estimatedCostInr: toInrSnapshot(Number(row.estimatedCost), rate),
        fxRateToInr: rate,
      },
    });
    travelsUpdated += 1;
  }

  console.log(
    `Backfill complete. PurchaseRequest: ${requestsUpdated}, Reimbursement: ${reimbursementsUpdated}, TravelRequest: ${travelsUpdated}`
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
