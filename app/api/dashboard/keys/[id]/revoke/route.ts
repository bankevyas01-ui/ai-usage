import { NextResponse } from "next/server";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/errors";

export async function POST(
  _request: Request,
  context: { params: { id: string } }
) {
  try {
    const developer = await getCurrentDeveloper();
    if (!developer) {
      throw new AppError("unauthorized", "Authentication required.", 401);
    }

    const key = await prisma.apiKey.findFirst({
      where: {
        id: context.params.id,
        developerId: developer.id,
      },
    });

    if (!key) {
      throw new AppError("not_found", "API key not found.", 404);
    }

    if (key.revokedAt) {
      return NextResponse.json({
        id: key.id,
        revokedAt: key.revokedAt,
      });
    }

    const updated = await prisma.apiKey.update({
      where: { id: key.id },
      data: { revokedAt: new Date() },
      select: {
        id: true,
        revokedAt: true,
      },
    });

    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
