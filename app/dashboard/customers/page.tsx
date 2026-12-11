import Link from "next/link";
import { Prisma } from "@prisma/client";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatCurrency } from "@/lib/utils";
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

interface CustomersPageProps {
  searchParams: {
    page?: string;
  };
}

const PAGE_SIZE = 20;

export default async function CustomersPage({
  searchParams,
}: CustomersPageProps) {
  const developer = await getCurrentDeveloper();
  if (!developer) return null;

  const page = Math.max(1, Number(searchParams.page ?? "1") || 1);

  const [customers, totalCount] = await Promise.all([
    prisma.customer.findMany({
      where: { developerId: developer.id },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        wallet: true,
        _count: { select: { usageEvents: true } },
      },
    }),
    prisma.customer.count({ where: { developerId: developer.id } }),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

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
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Customer Directory ({totalCount})</CardTitle>
          <span className="text-xs text-muted-foreground">
            Page {page} of {totalPages}
          </span>
        </CardHeader>
        <CardContent className="space-y-4">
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

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2">
              <Link
                href={`/dashboard/customers?page=${Math.max(1, page - 1)}`}
                aria-disabled={page <= 1}
                className={page <= 1 ? "pointer-events-none opacity-50" : ""}
              >
                <Button variant="outline" size="sm" disabled={page <= 1}>
                  Previous
                </Button>
              </Link>
              <Link
                href={`/dashboard/customers?page=${Math.min(totalPages, page + 1)}`}
                aria-disabled={page >= totalPages}
                className={
                  page >= totalPages ? "pointer-events-none opacity-50" : ""
                }
              >
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                >
                  Next
                </Button>
              </Link>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
