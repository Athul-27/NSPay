import type { Request, Response, NextFunction } from "express";
import type { ZodType } from "zod";
import { AppError } from "../lib/errors.js";

export function validate(schema: ZodType) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse({
      body: req.body,
      query: req.query,
      params: req.params,
    });
    if (!result.success) {
      return next(new AppError(422, "Validation failed", result.error.issues));
    }
    req.validated = result.data as { body: unknown; query: unknown; params: unknown };
    next();
  };
}