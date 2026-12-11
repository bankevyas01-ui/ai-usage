import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError } from "./errors";

export async function parseJsonBody<TSchema extends z.ZodTypeAny>(
  request: Request,
  schema: TSchema
): Promise<z.infer<TSchema>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new AppError("invalid_json", "Request body must be valid JSON.", 400);
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const message = firstIssue
      ? `${firstIssue.path.join(".") || "body"}: ${firstIssue.message}`
      : "Invalid request payload.";
    throw new AppError("validation_error", message, 400, {
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }

  return parsed.data;
}

export interface DecimalStringOptions {
  min?: number;
  exclusiveMin?: number;
  max?: number;
  maxDecimals?: number;
}

const PLAIN_DECIMAL_REGEX = /^-?\d+(?:\.\d+)?$/;

export function decimalString(options: DecimalStringOptions = {}) {
  const { min, exclusiveMin, max, maxDecimals = 8 } = options;

  return z
    .union([z.string(), z.number()])
    .superRefine((val, ctx) => {
      if (typeof val === "number") {
        if (!Number.isFinite(val)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Must be a finite number.",
          });
          return;
        }
      }

      const str = typeof val === "number" ? String(val) : val.trim();
      if (!str || str.length > 64 || !PLAIN_DECIMAL_REGEX.test(str)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "Must be a valid plain decimal number (no exponents, NaN, or Infinity).",
        });
        return;
      }

      const decimalParts = str.split(".");
      if (decimalParts[1] && decimalParts[1].length > maxDecimals) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Must have at most ${maxDecimals} decimal places.`,
        });
        return;
      }

      let dec: Prisma.Decimal;
      try {
        dec = new Prisma.Decimal(str);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Invalid decimal value.",
        });
        return;
      }

      if (exclusiveMin !== undefined && dec.lte(exclusiveMin)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Must be greater than ${exclusiveMin}.`,
        });
        return;
      }

      if (min !== undefined && dec.lt(min)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Must be at least ${min}.`,
        });
        return;
      }

      if (max !== undefined && dec.gt(max)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Must be at most ${max}.`,
        });
      }
    })
    .transform((val) => {
      const str = typeof val === "number" ? String(val) : val.trim();
      return new Prisma.Decimal(str);
    });
}
