import { prisma } from "../lib/prisma.js";

export async function notify(
  userId: string,
  type: string,
  title: string,
  message: string
): Promise<void> {
  await prisma.notification.create({ data: { userId, type, title, message } });
}