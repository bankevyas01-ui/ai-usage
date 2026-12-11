import { NextResponse } from "next/server";
import { z } from "zod";
import { generateApiKey, getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/errors";
import { parseJsonBody } from "@/lib/validation";

const createKeySchema = z.object({
  name: z.string().trim().min(1).max(64),
});

export async function GET() {
  try {
    const developer = await getCurrentDeveloper();
    if (!developer) {
      throw new AppError("unauthorized", "Authentication required.", 401);
    }

    const keys = await prisma.apiKey.findMany({
      where: { developerId: developer.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ keys });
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

    const body = await parseJsonBody(request, createKeySchema);
    const { rawKey, keyHash, keyPrefix } = generateApiKey();

    const created = await prisma.apiKey.create({
      data: {
        developerId: developer.id,
        name: body.name,
        keyHash,
        keyPrefix,
      },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      {
        key: {
          ...created,
          rawKey, // Shown ONLY ONCE at creation
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
