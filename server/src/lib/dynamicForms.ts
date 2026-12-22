import { z } from "zod";
import { AppError } from "./errors.js";

export type FormFieldType = "text" | "number" | "select" | "date";

export interface FormField {
  key: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  options?: string[];
}

export interface FormFieldColumn {
  key: string;
  label: string;
}

export interface FormResponseIssue {
  path: string[];
  message: string;
}

export const formFieldSchema = z
  .object({
    key: z
      .string()
      .regex(
        /^[a-z][a-z0-9_]{0,39}$/,
        "key must start with a lowercase letter and use only lowercase letters, digits and underscores (max 40 characters)"
      ),
    label: z.string().min(1).max(80, "label must be between 1 and 80 characters"),
    type: z.enum(["text", "number", "select", "date"]),
    required: z.boolean(),
    options: z
      .array(z.string().min(1).max(60, "each option must be between 1 and 60 characters"))
      .max(20, "options must contain at most 20 entries")
      .optional(),
  })
  .superRefine((field, ctx) => {
    if (field.type === "select") {
      if (field.options === undefined || field.options.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "select fields require a non-empty options array",
        });
      }
      return;
    }
    if (field.options !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "options are only allowed on select fields",
      });
    }
  });

export const formFieldsSchema = z
  .array(formFieldSchema)
  .max(12, "a template can define at most 12 form fields")
  .superRefine((fields, ctx) => {
    const seen = new Set<string>();
    fields.forEach((field, index) => {
      if (seen.has(field.key)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "key"],
          message: `duplicate form field key "${field.key}"`,
        });
      }
      seen.add(field.key);
    });
  });

export function parseFormFields(value: unknown): FormField[] {
  if (!Array.isArray(value)) return [];
  const fields: FormField[] = [];
  for (const item of value) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.key !== "string" || record.key === "") continue;
    if (typeof record.label !== "string" || record.label === "") continue;
    const type: FormFieldType =
      record.type === "number" || record.type === "select" || record.type === "date"
        ? record.type
        : "text";
    const field: FormField = {
      key: record.key,
      label: record.label,
      type,
      required: record.required === true,
    };
    if (type === "select" && Array.isArray(record.options)) {
      field.options = record.options.filter((option): option is string => typeof option === "string");
    }
    fields.push(field);
  }
  return fields;
}

export function formFieldColumns(value: unknown): FormFieldColumn[] {
  return parseFormFields(value).map((field) => ({ key: field.key, label: field.label }));
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDateString(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function asFormResponses(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function validateFormResponses(
  formResponses: Record<string, unknown>,
  formFields: FormField[]
): void {
  const issues: FormResponseIssue[] = [];
  const known = new Map(formFields.map((field) => [field.key, field]));
  for (const key of Object.keys(formResponses)) {
    if (!known.has(key)) {
      issues.push({ path: ["formResponses", key], message: "unknown form field" });
    }
  }
  for (const field of formFields) {
    const value = formResponses[field.key];
    const missing =
      value === undefined ||
      value === null ||
      (typeof value === "string" && value.trim() === "");
    if (field.required && missing) {
      issues.push({
        path: ["formResponses", field.key],
        message: `${field.label} is required`,
      });
      continue;
    }
    if (missing) continue;
    if (field.type === "text") {
      if (typeof value !== "string") {
        issues.push({ path: ["formResponses", field.key], message: "must be a string" });
      }
    } else if (field.type === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        issues.push({ path: ["formResponses", field.key], message: "must be a finite number" });
      }
    } else if (field.type === "date") {
      if (typeof value !== "string" || !isIsoDateString(value)) {
        issues.push({
          path: ["formResponses", field.key],
          message: "must be a date in YYYY-MM-DD format",
        });
      }
    } else if (field.type === "select") {
      const options = field.options ?? [];
      if (typeof value !== "string" || !options.includes(value)) {
        issues.push({
          path: ["formResponses", field.key],
          message: `must be one of: ${options.join(", ")}`,
        });
      }
    }
  }
  if (issues.length > 0) {
    throw new AppError(422, "Validation failed", issues);
  }
}