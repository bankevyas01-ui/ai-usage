import Link from "next/link";
import { notFound } from "next/navigation";
import { Prisma } from "@prisma/client";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { createPortalToken } from "@/lib/portal-token";
import { formatCurrency } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function CustomerDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const developer = await getCurrentDeveloper();
  if (!developer) return null;

  const customer = await prisma.customer.findFirst({
    where: {
      id: params.id,
      developerId: developer.id,
    },
    include: {
      wallet: {
        include: {
          transactions: {
            orderBy: { createdAt: "desc" },
            take: 30,
          },
        },
      },
      usageEvents: {
        orderBy: { createdAt: "desc" },
        take: 30,
      },
    },
  });

  if (!customer) {
    notFound();
  }

  const balance = customer.wallet
    ? new Prisma.Decimal(customer.wallet.balance).toFixed(6)
    : "0.00";
  const currency = customer.wallet?.currency ?? "USD";
  const portalToken = createPortalToken(developer.id, customer.externalId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/dashboard/customers"
            className="text-xs text-muted-foreground hover:underline"
          >
            ← Back to Customers
          </Link>
          <h1 className="text-2xl font-bold tracking-tight mt-1">
            {customer.externalId}
          </h1>
          <p className="text-sm text-muted-foreground">
            {customer.name ?? "Unnamed"} • {customer.email ?? "No email"}
          </p>
        </div>

        <Link href={`/portal/${portalToken}`} target="_blank">
          <Button variant="outline" size="sm">
            Open Customer Portal
          </Button>
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Wallet Balance
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatCurrency(balance, currency)}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Auto Top-Up
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {customer.wallet?.autoTopupEnabled ? (
              <>
                <Badge variant="success">Enabled</Badge>
                <p className="text-xs text-muted-foreground">
                  Threshold: $
                  {new Prisma.Decimal(
                    customer.wallet.autoTopupThreshold
                  ).toFixed(2)}{" "}
                  • Amount: $
                  {new Prisma.Decimal(customer.wallet.autoTopupAmount).toFixed(
                    2
                  )}
                </p>
              </>
            ) : (
              <Badge variant="secondary">Disabled</Badge>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Stripe Customer
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="font-mono text-xs">
              {customer.stripeCustomerId ?? "Not synced yet"}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Usage History</CardTitle>
        </CardHeader>
        <CardContent>
          {customer.usageEvents.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No usage events for this customer yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event ID</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Tokens (In / Out)</TableHead>
                  <TableHead>Cost</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customer.usageEvents.map((ev) => (
                  <TableRow key={ev.id}>
                    <TableCell className="font-mono text-xs">
                      {ev.eventId}
                    </TableCell>
                    <TableCell>
                      {ev.provider}/{ev.model}
                    </TableCell>
                    <TableCell className="text-xs">
                      {ev.inputTokens.toLocaleString()} /{" "}
                      {ev.outputTokens.toLocaleString()}
                    </TableCell>
                    <TableCell>
                      {formatCurrency(
                        new Prisma.Decimal(ev.cost).toFixed(6),
                        currency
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

      <Card>
        <CardHeader>
          <CardTitle>Wallet Transaction Ledger</CardTitle>
        </CardHeader>
        <CardContent>
          {!customer.wallet || customer.wallet.transactions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No wallet transactions yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Type</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Balance After</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customer.wallet.transactions.map((tx) => (
                  <TableRow key={tx.id}>
                    <TableCell>
                      <Badge variant="outline">{tx.type}</Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {new Prisma.Decimal(tx.amount).toFixed(6)}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {new Prisma.Decimal(tx.balanceAfter).toFixed(6)}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {tx.referenceId ?? "—"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {tx.createdAt.toISOString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
