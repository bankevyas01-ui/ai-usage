import { PaymentStatus, Prisma } from "@prisma/client";
import { Download } from "lucide-react";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatCurrency } from "@/lib/utils";
import { AlertSettingsForm } from "@/components/alert-settings-form";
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

export default async function BillingPage() {
  const developer = await getCurrentDeveloper();
  if (!developer) return null;

  const [payments, transactions, alertSettings] = await Promise.all([
    prisma.payment.findMany({
      where: { customer: { developerId: developer.id } },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        customer: { select: { externalId: true } },
      },
    }),
    prisma.walletTransaction.findMany({
      where: { wallet: { customer: { developerId: developer.id } } },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        wallet: {
          include: { customer: { select: { externalId: true } } },
        },
      },
    }),
    prisma.alertSettings.findUnique({
      where: { developerId: developer.id },
    }),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Billing &amp; Ledger
          </h1>
          <p className="text-sm text-muted-foreground">
            Stripe payments, immutable wallet ledger, CSV exports, and alert
            thresholds.
          </p>
        </div>

        <div className="flex gap-2">
          <a href="/api/dashboard/export?type=usage">
            <Button variant="outline" size="sm">
              <Download className="mr-2 h-4 w-4" />
              Export Usage CSV
            </Button>
          </a>
          <a href="/api/dashboard/export?type=transactions">
            <Button variant="outline" size="sm">
              <Download className="mr-2 h-4 w-4" />
              Export Ledger CSV
            </Button>
          </a>
        </div>
      </div>

      <AlertSettingsForm
        initialEmail={alertSettings?.lowBalanceEmail ?? developer.email}
        initialThreshold={
          alertSettings
            ? new Prisma.Decimal(alertSettings.alertThreshold).toFixed(2)
            : "5.00"
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Stripe Payments ({payments.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No Stripe payments recorded yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-mono text-xs">
                      {p.customer.externalId}
                    </TableCell>
                    <TableCell className="text-xs">{p.type}</TableCell>
                    <TableCell className="font-medium">
                      {formatCurrency(
                        new Prisma.Decimal(p.amount).toFixed(2),
                        p.currency
                      )}
                    </TableCell>
                    <TableCell>
                      {p.status === PaymentStatus.SUCCEEDED ? (
                        <Badge variant="success">SUCCEEDED</Badge>
                      ) : p.status === PaymentStatus.FAILED ? (
                        <Badge variant="destructive">FAILED</Badge>
                      ) : (
                        <Badge variant="secondary">PENDING</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {p.createdAt.toISOString()}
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
          <CardTitle>Recent Wallet Ledger ({transactions.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {transactions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No wallet transactions yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Balance After</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.map((tx) => (
                  <TableRow key={tx.id}>
                    <TableCell className="font-mono text-xs">
                      {tx.wallet.customer.externalId}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{tx.type}</Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {new Prisma.Decimal(tx.amount).toFixed(6)}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {new Prisma.Decimal(tx.balanceAfter).toFixed(6)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {tx.description ?? "—"}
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
