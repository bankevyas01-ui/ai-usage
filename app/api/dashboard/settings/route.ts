import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/errors";
import { decimalString, parseJsonBody } from "@/lib/validation";

const alertSettingsSchema = z.object({
  lowBalanceEmail: z.string().trim().email().nullable().optional(),
  alertThreshold: decimalString({ min: 0, max: 100_000, maxDecimals: 8 }),
});

export async function GET() {
  try {
    const developer = await getCurrentDeveloper();
    if (!developer) {
      throw new AppError("unauthorized", "Authentication required.", 401);
    }

    const settings = await prisma.alertSettings.findUnique({
      where: { developerId: developer.id },
    });

    return NextResponse.json({
      lowBalanceEmail: settings?.lowBalanceEmail ?? developer.email,
      alertThreshold: settings
        ? new Prisma.Decimal(settings.alertThreshold).toFixed(2)
        : "5.00",
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const developer = await getCurrentDeveloper();
    if (!developer) {
      throw new AppError("unauthorized", "Authentication required.", 401);
    }

    const body = await parseJsonBody(request, alertSettingsSchema);
    const saved = await prisma.alertSettings.upsert({
      where: { developerId: developer.id },
      update: {
        lowBalanceEmail: body.lowBalanceEmail ?? developer.email,
        alertThreshold: body.alertThreshold,
      },
      create: {
        developerId: developer.id,
        lowBalanceEmail: body.lowBalanceEmail ?? developer.email,
        alertThreshold: body.alertThreshold,
      },
    });

    return NextResponse.json({
      lowBalanceEmail: saved.lowBalanceEmail,
      alertThreshold: new Prisma.Decimal(saved.alertThreshold).toFixed(2),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
