import multer from "multer";
import path from "node:path";
import crypto from "node:crypto";
import { AppError } from "./errors.js";
import { UPLOADS_DIR } from "./paths.js";

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

export const receiptUpload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    const ok = /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.mimetype);
    if (!ok) {
      cb(new AppError(400, "Only JPEG, PNG, WEBP images and PDF files are allowed"));
      return;
    }
    cb(null, true);
  },
});