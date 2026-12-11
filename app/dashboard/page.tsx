import { Prisma } from "@prisma/client";
import { Activity, Coins, Cpu, Users } from "lucide-react";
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

export default async function DashboardOverviewPage() {
  const developer = await getCurrentDeveloper();
  if (!developer) return null;

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [aggregates, activeCustomerGroups, recentEvents] = await Promise.all([
    prisma.usageEvent.aggregate({
      where: { developerId: developer.id },
      _count: { id: true },
      _sum: { totalTokens: true, cost: true },
    }),
    prisma.usageEvent.groupBy({
      by: ["customerId"],
      where: {
        developerId: developer.id,
        createdAt: { gte: thirtyDaysAgo },
      },
    }),
    prisma.usageEvent.findMany({
      where: { developerId: developer.id },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: {
        customer: { select: { externalId: true, name: true } },
      },
    }),
  ]);

  const totalRequests = aggregates._count.id;
  const totalTokens = aggregates._sum.totalTokens ?? 0;
  const totalCost = aggregates._sum.cost
    ? new Prisma.Decimal(aggregates._sum.cost).toFixed(4)
    : "0.0000";
  const activeCustomers = activeCustomerGroups.length;

  const stats = [
    {
      label: "Total Requests",
      value: totalRequests.toLocaleString(),
      icon: Activity,
    },
    {
      label: "Total Tokens",
      value: totalTokens.toLocaleString(),
      icon: Cpu,
    },
    {
      label: "Total Cost",
      value: formatCurrency(totalCost),
      icon: Coins,
    },
    {
      label: "Active Customers (30d)",
      value: activeCustomers.toLocaleString(),
      icon: Users,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Overview</h1>
        <p className="text-sm text-muted-foreground">
          Monitor API usage, token consumption, and billed costs across your
          customers.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {stat.label}
                </CardTitle>
                <Icon className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{stat.value}</div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Usage Events</CardTitle>
        </CardHeader>
        <CardContent>
          {recentEvents.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No usage events recorded yet. Send a POST request to{" "}
              <code>/api/v1/usage</code> to get started.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event ID</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Tokens</TableHead>
                  <TableHead>Cost</TableHead>
                  <TableHead>Timestamp</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentEvents.map((ev) => (
                  <TableRow key={ev.id}>
                    <TableCell className="font-mono text-xs">
                      {ev.eventId}
                    </TableCell>
                    <TableCell>{ev.customer.externalId}</TableCell>
                    <TableCell>
                      {ev.provider}/{ev.model}
                    </TableCell>
                    <TableCell>{ev.totalTokens.toLocaleString()}</TableCell>
                    <TableCell>
                      {formatCurrency(new Prisma.Decimal(ev.cost).toFixed(6))}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">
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
  );
}
