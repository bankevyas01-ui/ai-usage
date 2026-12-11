import { Prisma } from "@prisma/client";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatCurrency } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default async function CustomersPage() {
  const developer = await getCurrentDeveloper();
  if (!developer) return null;

  const customers = await prisma.customer.findMany({
    where: { developerId: developer.id },
    orderBy: { createdAt: "desc" },
    include: {
      wallet: true,
      _count: { select: { usageEvents: true } },
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Customers</h1>
        <p className="text-sm text-muted-foreground">
          End-users tracked via <code>POST /api/v1/customers</code> and their
          wallet balances.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Customer Directory ({customers.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {customers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No customers yet. Create one via{" "}
              <code>POST /api/v1/customers</code>.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>External ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Wallet Balance</TableHead>
                  <TableHead>Usage Events</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customers.map((customer) => {
                  const balance = customer.wallet
                    ? new Prisma.Decimal(customer.wallet.balance).toFixed(6)
                    : "0.00";
                  const currency = customer.wallet?.currency ?? "USD";

                  return (
                    <TableRow key={customer.id}>
                      <TableCell className="font-mono text-xs">
                        {customer.externalId}
                      </TableCell>
                      <TableCell>{customer.name ?? "—"}</TableCell>
                      <TableCell>{customer.email ?? "—"}</TableCell>
                      <TableCell className="font-medium">
                        {formatCurrency(balance, currency)}
                      </TableCell>
                      <TableCell>{customer._count.usageEvents}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {customer.createdAt.toLocaleDateString()}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
