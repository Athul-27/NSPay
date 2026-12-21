import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { RATES_TO_INR } from "../src/lib/rates.js";

const prisma = new PrismaClient();

const PASSWORD = "password123";

async function main() {
  const hash = await bcrypt.hash(PASSWORD, 10);

  const users = await Promise.all([
    prisma.user.upsert({
      where: { email: "requester@demo.com" },
      update: {},
      create: { name: "Ravi Requester", email: "requester@demo.com", passwordHash: hash, role: "REQUESTER", department: "Engineering" },
    }),
    prisma.user.upsert({
      where: { email: "neha@demo.com" },
      update: {},
      create: { name: "Neha Kapoor", email: "neha@demo.com", passwordHash: hash, role: "REQUESTER", department: "Sales" },
    }),
    prisma.user.upsert({
      where: { email: "approver@demo.com" },
      update: {},
      create: { name: "Priya Approver", email: "approver@demo.com", passwordHash: hash, role: "APPROVER", department: "Management" },
    }),
    prisma.user.upsert({
      where: { email: "approver2@demo.com" },
      update: {},
      create: { name: "Arjun Approver", email: "approver2@demo.com", passwordHash: hash, role: "APPROVER", department: "Finance" },
    }),
    prisma.user.upsert({
      where: { email: "admin@demo.com" },
      update: {},
      create: { name: "Ada Admin", email: "admin@demo.com", passwordHash: hash, role: "ADMIN", department: "IT" },
    }),
  ]);

  const [requester, , priya, arjun] = users;

  await Promise.all(
    Object.entries(RATES_TO_INR).map(([currency, rateToInr]) =>
      prisma.rate.upsert({
        where: { currency },
        update: {},
        create: { currency, rateToInr },
      })
    )
  );

  const templateCount = await prisma.approvalTemplate.count();
  if (templateCount === 0) {
    await prisma.approvalTemplate.create({
      data: {
        name: "Material — 2-step",
        requestType: "MATERIAL",
        steps: {
          create: [
            { approverId: priya.id, stepOrder: 1 },
            { approverId: arjun.id, stepOrder: 2 },
          ],
        },
      },
    });
    await prisma.approvalTemplate.create({
      data: {
        name: "Travel — 1-step",
        requestType: "TRAVEL",
        steps: { create: [{ approverId: priya.id, stepOrder: 1 }] },
      },
    });
    await prisma.approvalTemplate.create({
      data: {
        name: "Service — 1-step",
        requestType: "SERVICE",
        steps: { create: [{ approverId: arjun.id, stepOrder: 1 }] },
      },
    });
  }

  const highValue = await prisma.approvalTemplate.findFirst({
    where: { name: "Material — High Value" },
  });
  if (!highValue) {
    await prisma.approvalTemplate.create({
      data: {
        name: "Material — High Value",
        requestType: "MATERIAL",
        minAmountInr: 2000000,
        steps: {
          create: [
            { approverId: priya.id, stepOrder: 1 },
            { approverId: arjun.id, stepOrder: 2 },
          ],
        },
      },
    });
  }

  const lowValue = await prisma.approvalTemplate.findFirst({
    where: { name: "Material — Low Value" },
  });
  if (!lowValue) {
    await prisma.approvalTemplate.create({
      data: {
        name: "Material — Low Value",
        requestType: "MATERIAL",
        maxAmountInr: 85000,
        steps: { create: [{ approverId: priya.id, stepOrder: 1 }] },
      },
    });
  }

  const policyCount = await prisma.budgetPolicy.count();
  if (policyCount === 0) {
    await prisma.budgetPolicy.createMany({
      data: [
        { department: "Engineering", category: null, monthlyLimitInr: 8000000 },
        { department: "Sales", category: null, monthlyLimitInr: 2000000 },
        { department: "Marketing", category: null, monthlyLimitInr: 1600000 },
        { department: "Finance", category: null, monthlyLimitInr: 1200000 },
        { department: "HR", category: null, monthlyLimitInr: 1200000 },
        { department: "Operations", category: null, monthlyLimitInr: 2500000 },
      ],
    });
  }

  const PROJECT_BUDGETS = [
    { projectId: "PRJ-PLATFORM", name: "Platform Reliability", monthlyLimitInr: 350000 },
    { projectId: "PRJ-WEB", name: "Web Storefront", monthlyLimitInr: 1600000 },
    { projectId: "PRJ-MOBILE", name: "Mobile Apps", monthlyLimitInr: 1200000 },
    { projectId: "PRJ-INFRA", name: "Infrastructure", monthlyLimitInr: 2000000 },
    { projectId: "PRJ-GROWTH", name: "Growth Experiments", monthlyLimitInr: 800000 },
    { projectId: "PRJ-OPS", name: "Operations Tooling", monthlyLimitInr: 1000000 },
  ];

  await Promise.all(
    PROJECT_BUDGETS.map((p) =>
      prisma.projectBudget.upsert({
        where: { projectId: p.projectId },
        update: {},
        create: p,
      })
    )
  );

  const requestCount = await prisma.purchaseRequest.count();
  if (requestCount === 0) {
    const now = new Date();
    await prisma.purchaseRequest.create({
      data: {
        type: "MATERIAL",
        title: "2x Developer Laptops",
        description: "Replacement laptops for two new engineering hires.",
        amount: 265000,
        currency: "INR",
        projectId: "PRJ-PLATFORM",
        department: "Engineering",
        status: "APPROVED",
        createdById: requester.id,
        approvalSteps: {
          create: [
            { approverId: priya.id, stepOrder: 1, status: "APPROVED", decidedAt: now },
            { approverId: arjun.id, stepOrder: 2, status: "APPROVED", decidedAt: now },
          ],
        },
      },
    });
  }

  console.log("Seed complete. Demo login: any seeded email / password123");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());