import Link from "next/link";
import { Prisma } from "@prisma/client";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatCurrency } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface UsagePageProps {
  searchParams: {
    customer?: string;
    model?: string;
    from?: string;
    to?: string;
    page?: string;
  };
}

const PAGE_SIZE = 20;

export default async function UsagePage({ searchParams }: UsagePageProps) {
  const developer = await getCurrentDeveloper();
  if (!developer) return null;

  const page = Math.max(1, Number(searchParams.page ?? "1") || 1);
  const customerFilter = searchParams.customer?.trim() ?? "";
  const modelFilter = searchParams.model?.trim() ?? "";
  const fromFilter = searchParams.from?.trim() ?? "";
  const toFilter = searchParams.to?.trim() ?? "";

  const where: Prisma.UsageEventWhereInput = {
    developerId: developer.id,
  };

  if (customerFilter) {
    where.customer = {
      externalId: { contains: customerFilter, mode: "insensitive" },
    };
  }

  if (modelFilter) {
    where.model = { contains: modelFilter, mode: "insensitive" };
  }

  if (fromFilter || toFilter) {
    where.createdAt = {};
    if (fromFilter) {
      const fromDate = new Date(fromFilter);
      if (!Number.isNaN(fromDate.getTime())) {
        where.createdAt.gte = fromDate;
      }
    }
    if (toFilter) {
      const toDate = new Date(toFilter);
      if (!Number.isNaN(toDate.getTime())) {
        toDate.setHours(23, 59, 59, 999);
        where.createdAt.lte = toDate;
      }
    }
  }

  const [events, totalCount] = await Promise.all([
    prisma.usageEvent.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        customer: { select: { externalId: true } },
      },
    }),
    prisma.usageEvent.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  function pageHref(targetPage: number): string {
    const params = new URLSearchParams();
    if (customerFilter) params.set("customer", customerFilter);
    if (modelFilter) params.set("model", modelFilter);
    if (fromFilter) params.set("from", fromFilter);
    if (toFilter) params.set("to", toFilter);
    params.set("page", String(targetPage));
    return `/dashboard/usage?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Usage Logs</h1>
        <p className="text-sm text-muted-foreground">
          Filter billed usage events by date range, customer external ID, or
          model.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            method="GET"
            action="/dashboard/usage"
            className="grid gap-3 sm:grid-cols-5 sm:items-end"
          >
            <div className="space-y-1">
              <label className="text-xs font-medium">Customer ID</label>
              <Input
                name="customer"
                placeholder="cust_demo_001"
                defaultValue={customerFilter}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Model</label>
              <Input
                name="model"
                placeholder="gpt-4o"
                defaultValue={modelFilter}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">From Date</label>
              <Input name="from" type="date" defaultValue={fromFilter} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">To Date</label>
              <Input name="to" type="date" defaultValue={toFilter} />
            </div>
            <div className="flex gap-2">
              <Button type="submit" className="flex-1">
                Apply
              </Button>
              <Link href="/dashboard/usage">
                <Button type="button" variant="outline">
                  Reset
                </Button>
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Events ({totalCount})</CardTitle>
          <span className="text-xs text-muted-foreground">
            Page {page} of {totalPages}
          </span>
        </CardHeader>
        <CardContent className="space-y-4">
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No usage events match your filters.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event ID</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Provider / Model</TableHead>
                  <TableHead>In / Out Tokens</TableHead>
                  <TableHead>Cost</TableHead>
                  <TableHead>Timestamp</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.map((ev) => (
                  <TableRow key={ev.id}>
                    <TableCell className="font-mono text-xs">
                      {ev.eventId}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {ev.customer.externalId}
                    </TableCell>
                    <TableCell>
                      {ev.provider}/{ev.model}
                    </TableCell>
                    <TableCell className="text-xs">
                      {ev.inputTokens.toLocaleString()} /{" "}
                      {ev.outputTokens.toLocaleString()}
                    </TableCell>
                    <TableCell className="font-medium">
                      {formatCurrency(new Prisma.Decimal(ev.cost).toFixed(6))}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {ev.createdAt.toISOString()}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <div className="flex items-center justify-between pt-2">
            <Link
              href={pageHref(Math.max(1, page - 1))}
              aria-disabled={page <= 1}
              className={page <= 1 ? "pointer-events-none opacity-50" : ""}
            >
              <Button variant="outline" size="sm" disabled={page <= 1}>
                Previous
              </Button>
            </Link>
            <Link
              href={pageHref(Math.min(totalPages, page + 1))}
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
        </CardContent>
      </Card>
    </div>
  );
}
