import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authenticateApiKey } from "@/lib/auth";
import { handleApiError } from "@/lib/errors";
import { calculateCost } from "@/lib/pricing";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/validation";
import { recordUsageAndDeduct } from "@/lib/wallet";

const usageEventSchema = z.object({
  eventId: z.string().trim().min(1).max(128),
  customerId: z.string().trim().min(1).max(128),
  provider: z.string().trim().min(1).max(64),
  model: z.string().trim().min(1).max(128),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  metadata: z.record(z.unknown()).optional().default({}),
});

export async function POST(request: Request) {
  try {
    checkRateLimit(`v1:${getClientIp(request)}`);
    const { developerId } = await authenticateApiKey(request);
    const body = await parseJsonBody(request, usageEventSchema);

    const cost = await calculateCost(
      body.provider,
      body.model,
      body.inputTokens,
      body.outputTokens,
      developerId
    );

    const result = await recordUsageAndDeduct({
      eventId: body.eventId,
      developerId,
      externalCustomerId: body.customerId,
      provider: body.provider,
      model: body.model,
      inputTokens: body.inputTokens,
      outputTokens: body.outputTokens,
      cost,
      metadata: body.metadata as Prisma.InputJsonValue,
    });

    return NextResponse.json(
      {
        eventId: result.eventId,
        cost: result.cost,
        remainingBalance: result.remainingBalance,
      },
      { status: result.idempotentReplay ? 200 : 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
