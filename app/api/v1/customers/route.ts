import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authenticateApiKey } from "@/lib/auth";
import { corsPreflightResponse, withCors } from "@/lib/cors";
import { prisma } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/errors";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/validation";

const createCustomerSchema = z.object({
  externalId: z.string().trim().min(1).max(128),
  email: z.string().trim().email().optional(),
  name: z.string().trim().min(1).max(128).optional(),
  currency: z.string().trim().length(3).default("USD"),
});

export async function OPTIONS(request: Request) {
  return corsPreflightResponse(request);
}

export async function POST(request: Request) {
  try {
    await checkRateLimit(`ip:${getClientIp(request)}`);
    const { developerId, apiKeyId } = await authenticateApiKey(request);
    await checkRateLimit(`key:${apiKeyId}`);
    const body = await parseJsonBody(request, createCustomerSchema);

    const existing = await prisma.customer.findUnique({
      where: {
        developerId_externalId: {
          developerId,
          externalId: body.externalId,
        },
      },
    });

    if (existing) {
      throw new AppError(
        "customer_exists",
        `Customer with externalId "${body.externalId}" already exists.`,
        409
      );
    }

    const customer = await prisma.customer.create({
      data: {
        developerId,
        externalId: body.externalId,
        email: body.email ?? null,
        name: body.name ?? null,
        wallet: {
          create: {
            balance: new Prisma.Decimal(0),
            currency: body.currency.toUpperCase(),
          },
        },
      },
      include: {
        wallet: true,
      },
    });

    return withCors(
      NextResponse.json(
        {
          id: customer.id,
          externalId: customer.externalId,
          email: customer.email,
          name: customer.name,
          createdAt: customer.createdAt,
          wallet: customer.wallet
            ? {
                id: customer.wallet.id,
                balance: new Prisma.Decimal(customer.wallet.balance).toFixed(8),
                currency: customer.wallet.currency,
              }
            : null,
        },
        { status: 201 }
      ),
      request
    );
  } catch (err) {
    return withCors(handleApiError(err), request);
  }
}
