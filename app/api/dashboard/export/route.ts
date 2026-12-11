import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { AppError, handleApiError } from "@/lib/errors";

function csvEscape(val: unknown): string {
  const str = String(val ?? "");
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(request: Request) {
  try {
    const developer = await getCurrentDeveloper();
    if (!developer) {
      throw new AppError("unauthorized", "Authentication required.", 401);
    }

    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") ?? "usage";

    if (type === "transactions") {
      const transactions = await prisma.walletTransaction.findMany({
        where: {
          wallet: { customer: { developerId: developer.id } },
        },
        orderBy: { createdAt: "desc" },
        take: 5000,
        include: {
          wallet: {
            include: { customer: { select: { externalId: true } } },
          },
        },
      });

      const header = [
        "id",
        "customerExternalId",
        "type",
        "amount",
        "balanceAfter",
        "referenceId",
        "description",
        "createdAt",
      ].join(",");

      const rows = transactions.map((tx) =>
        [
          tx.id,
          tx.wallet.customer.externalId,
          tx.type,
          new Prisma.Decimal(tx.amount).toFixed(8),
          new Prisma.Decimal(tx.balanceAfter).toFixed(8),
          tx.referenceId ?? "",
          tx.description ?? "",
          tx.createdAt.toISOString(),
        ]
          .map(csvEscape)
          .join(",")
      );

      return new NextResponse([header, ...rows].join("\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition":
            'attachment; filename="aiusage-transactions.csv"',
        },
      });
    }

    const events = await prisma.usageEvent.findMany({
      where: { developerId: developer.id },
      orderBy: { createdAt: "desc" },
      take: 5000,
      include: {
        customer: { select: { externalId: true } },
      },
    });

    const header = [
      "eventId",
      "customerExternalId",
      "provider",
      "model",
      "inputTokens",
      "outputTokens",
      "totalTokens",
      "cost",
      "createdAt",
    ].join(",");

    const rows = events.map((ev) =>
      [
        ev.eventId,
        ev.customer.externalId,
        ev.provider,
        ev.model,
        ev.inputTokens,
        ev.outputTokens,
        ev.totalTokens,
        new Prisma.Decimal(ev.cost).toFixed(8),
        ev.createdAt.toISOString(),
      ]
        .map(csvEscape)
        .join(",")
    );

    return new NextResponse([header, ...rows].join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="aiusage-events.csv"',
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
