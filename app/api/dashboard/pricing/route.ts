import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/errors";
import { parseJsonBody } from "@/lib/validation";

const upsertPricingSchema = z.object({
  provider: z.enum(["openai", "anthropic", "google", "custom"]),
  model: z.string().trim().min(1).max(128),
  inputPricePer1K: z
    .union([z.string(), z.number()])
    .transform((val) => new Prisma.Decimal(val))
    .refine((d) => d.gte(0), { message: "Price must be non-negative" }),
  outputPricePer1K: z
    .union([z.string(), z.number()])
    .transform((val) => new Prisma.Decimal(val))
    .refine((d) => d.gte(0), { message: "Price must be non-negative" }),
  currency: z.string().trim().length(3).default("USD"),
});

export async function GET() {
  try {
    const developer = await getCurrentDeveloper();
    if (!developer) {
      throw new AppError("unauthorized", "Authentication required.", 401);
    }

    const pricing = await prisma.modelPricing.findMany({
      where: { developerId: developer.id },
      orderBy: [{ provider: "asc" }, { model: "asc" }],
    });

    return NextResponse.json({
      pricing: pricing.map((p) => ({
        id: p.id,
        provider: p.provider,
        model: p.model,
        inputPricePer1K: new Prisma.Decimal(p.inputPricePer1K).toString(),
        outputPricePer1K: new Prisma.Decimal(p.outputPricePer1K).toString(),
        currency: p.currency,
        createdAt: p.createdAt,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const developer = await getCurrentDeveloper();
    if (!developer) {
      throw new AppError("unauthorized", "Authentication required.", 401);
    }

    const body = await parseJsonBody(request, upsertPricingSchema);

    const saved = await prisma.modelPricing.upsert({
      where: {
        developerId_provider_model: {
          developerId: developer.id,
          provider: body.provider,
          model: body.model,
        },
      },
      update: {
        inputPricePer1K: body.inputPricePer1K,
        outputPricePer1K: body.outputPricePer1K,
        currency: body.currency.toUpperCase(),
      },
      create: {
        developerId: developer.id,
        provider: body.provider,
        model: body.model,
        inputPricePer1K: body.inputPricePer1K,
        outputPricePer1K: body.outputPricePer1K,
        currency: body.currency.toUpperCase(),
      },
    });

    return NextResponse.json({
      pricing: {
        id: saved.id,
        provider: saved.provider,
        model: saved.model,
        inputPricePer1K: new Prisma.Decimal(saved.inputPricePer1K).toString(),
        outputPricePer1K: new Prisma.Decimal(saved.outputPricePer1K).toString(),
        currency: saved.currency,
        createdAt: saved.createdAt,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
