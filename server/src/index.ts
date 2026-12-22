import "dotenv/config";
import express from "express";
import cors from "cors";
import { mkdirSync } from "node:fs";
import { UPLOADS_DIR } from "./lib/paths.js";
import { notFound, errorHandler } from "./middleware/error.js";
import authRoutes from "./routes/auth.js";
import requestRoutes from "./routes/requests.js";
import commentRoutes from "./routes/comments.js";
import receiptRoutes from "./routes/receipts.js";
import approvalRoutes from "./routes/approvals.js";
import intakeRoutes from "./routes/intake.js";
import travelRoutes from "./routes/travel.js";
import reimbursementRoutes from "./routes/reimbursements.js";
import notificationRoutes from "./routes/notifications.js";
import exportRoutes from "./routes/exports.js";
import adminRoutes from "./routes/admin.js";
import dashboardRoutes from "./routes/dashboard.js";
import projectRoutes from "./routes/projects.js";
import chatRoutes from "./routes/chat.js";
import { runSlaReminders, slaRemindersEnabled, SLA_REMINDER_INTERVAL_MS } from "./services/sla.js";
import { syncFxRates, fxSyncEnabled, FX_SYNC_INTERVAL_MS } from "./services/fxSync.js";

mkdirSync(UPLOADS_DIR, { recursive: true });

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "hackathon-server", time: new Date().toISOString() });
});

app.use("/api/auth", authRoutes);
app.use("/api/requests", requestRoutes);
app.use("/api/requests", commentRoutes);
app.use("/api/receipts", receiptRoutes);
app.use("/api/approvals", approvalRoutes);
app.use("/api/intake", intakeRoutes);
app.use("/api/travel", travelRoutes);
app.use("/api/reimbursements", reimbursementRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/export", exportRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/chat", chatRoutes);

app.use(notFound);
app.use(errorHandler);

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

if (slaRemindersEnabled()) {
  const timer = setInterval(() => {
    void runSlaReminders().catch((err) => {
      console.error("SLA reminder job failed", err);
    });
  }, SLA_REMINDER_INTERVAL_MS);
  timer.unref();
}

if (fxSyncEnabled()) {
  const timer = setInterval(() => {
    void syncFxRates().catch((err) => {
      console.error("FX sync job failed", err);
    });
  }, FX_SYNC_INTERVAL_MS);
  timer.unref();
}