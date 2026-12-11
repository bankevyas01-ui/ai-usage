import { notFound } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { verifyPortalToken } from "@/lib/portal-token";
import { formatCurrency } from "@/lib/utils";
import { PortalClient } from "@/components/portal-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const dynamic = "force-dynamic";

export default async function CustomerPortalPage({
  params,
  searchParams,
}: {
  params: { token: string };
  searchParams: { status?: string };
}) {
  const verified = verifyPortalToken(params.token);
  if (!verified) {
    notFound();
  }

  const customer = await prisma.customer.findUnique({
    where: {
      developerId_externalId: {
        developerId: verified.developerId,
        externalId: verified.externalId,
      },
    },
    include: {
      wallet: true,
      usageEvents: {
        orderBy: { createdAt: "desc" },
        take: 15,
      },
    },
  });

  if (!customer || !customer.wallet) {
    notFound();
  }

  const balance = new Prisma.Decimal(customer.wallet.balance).toFixed(4);

  return (
    <main className="min-h-screen bg-slate-50 py-10 px-4">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Customer Billing Portal</h1>
            <p className="text-sm text-muted-foreground">
              Account: <code>{customer.externalId}</code>
            </p>
          </div>
          <Card className="px-5 py-3">
            <div className="text-xs text-muted-foreground">Current Balance</div>
            <div className="text-2xl font-bold">
              {formatCurrency(balance, customer.wallet.currency)}
            </div>
          </Card>
        </div>

        {searchParams.status === "success" && (
          <div className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
            Payment submitted! Your wallet balance updates as soon as the Stripe
            webhook confirms.
          </div>
        )}

        <PortalClient
          token={params.token}
          initialEnabled={customer.wallet.autoTopupEnabled}
          initialThreshold={new Prisma.Decimal(
            customer.wallet.autoTopupThreshold
          ).toFixed(2)}
          initialAmount={new Prisma.Decimal(
            customer.wallet.autoTopupAmount
          ).toFixed(2)}
        />

        <Card>
          <CardHeader>
            <CardTitle>Recent AI Usage</CardTitle>
          </CardHeader>
          <CardContent>
            {customer.usageEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No usage recorded yet.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Model</TableHead>
                    <TableHead>Tokens</TableHead>
                    <TableHead>Cost</TableHead>
                    <TableHead>Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customer.usageEvents.map((ev) => (
                    <TableRow key={ev.id}>
                      <TableCell>
                        {ev.provider}/{ev.model}
                      </TableCell>
                      <TableCell>{ev.totalTokens.toLocaleString()}</TableCell>
                      <TableCell>
                        {formatCurrency(
                          new Prisma.Decimal(ev.cost).toFixed(6),
                          customer.wallet?.currency ?? "USD"
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {ev.createdAt.toISOString()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
