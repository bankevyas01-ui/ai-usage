import Link from "next/link";
import { PaymentStatus, Prisma } from "@prisma/client";
import { Activity, Coins, Cpu, DollarSign } from "lucide-react";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatCurrency } from "@/lib/utils";
import { AnalyticsCharts } from "@/components/analytics-charts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface DailyUsageRow {
  day: Date;
  total_cost: Prisma.Decimal | string;
}

export default async function DashboardOverviewPage({
  searchParams,
}: {
  searchParams: { days?: string };
}) {
  const developer = await getCurrentDeveloper();
  if (!developer) return null;

  const daysParam = Number(searchParams.days ?? "30");
  const days = daysParam === 7 || daysParam === 90 ? daysParam : 30;
  const since = new Date();
  since.setDate(since.getDate() - days);

  const [
    aggregates,
    topupRevenueAgg,
    dailyRows,
    modelGroups,
    providerGroups,
  ] = await Promise.all([
    prisma.usageEvent.aggregate({
      where: { developerId: developer.id, createdAt: { gte: since } },
      _count: { id: true },
      _sum: { totalTokens: true, cost: true },
    }),
    prisma.payment.aggregate({
      where: {
        customer: { developerId: developer.id },
        status: PaymentStatus.SUCCEEDED,
        createdAt: { gte: since },
      },
      _sum: { amount: true },
    }),
    prisma.$queryRaw<DailyUsageRow[]>`
      SELECT date_trunc('day', "createdAt") AS day,
             COALESCE(SUM("cost"), 0) AS total_cost
      FROM "UsageEvent"
      WHERE "developerId" = ${developer.id}
        AND "createdAt" >= ${since}
      GROUP BY day
      ORDER BY day ASC
    `,
    prisma.usageEvent.groupBy({
      by: ["model"],
      where: { developerId: developer.id, createdAt: { gte: since } },
      _sum: { totalTokens: true },
      orderBy: { _sum: { totalTokens: "desc" } },
      take: 8,
    }),
    prisma.usageEvent.groupBy({
      by: ["provider"],
      where: { developerId: developer.id, createdAt: { gte: since } },
      _sum: { cost: true },
    }),
  ]);

  const totalRequests = aggregates._count.id;
  const totalTokens = aggregates._sum.totalTokens ?? 0;
  const totalSpend = aggregates._sum.cost
    ? new Prisma.Decimal(aggregates._sum.cost).toFixed(4)
    : "0.0000";
  const topupRevenue = topupRevenueAgg._sum.amount
    ? new Prisma.Decimal(topupRevenueAgg._sum.amount).toFixed(2)
    : "0.00";

  const dailyCost = dailyRows.map((row) => ({
    date: new Date(row.day).toISOString().slice(0, 10),
    cost: Number(new Prisma.Decimal(row.total_cost).toFixed(6)),
  }));

  const tokensByModel = modelGroups.map((g) => ({
    model: g.model,
    tokens: g._sum.totalTokens ?? 0,
  }));

  const costByProvider = providerGroups.map((g) => ({
    provider: g.provider,
    cost: Number(
      new Prisma.Decimal(g._sum.cost ?? 0).toFixed(6)
    ),
  }));

  const stats = [
    {
      label: `Total Spend (${days}d)`,
      value: formatCurrency(totalSpend),
      icon: Coins,
    },
    {
      label: `Total Tokens (${days}d)`,
      value: totalTokens.toLocaleString(),
      icon: Cpu,
    },
    {
      label: `Requests (${days}d)`,
      value: totalRequests.toLocaleString(),
      icon: Activity,
    },
    {
      label: `Top-Up Revenue (${days}d)`,
      value: formatCurrency(topupRevenue),
      icon: DollarSign,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Overview</h1>
          <p className="text-sm text-muted-foreground">
            Usage analytics, token breakdown, and Stripe top-up revenue.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {[7, 30, 90].map((d) => (
            <Link key={d} href={`/dashboard?days=${d}`}>
              <Button
                variant={days === d ? "default" : "outline"}
                size="sm"
              >
                {d}d
              </Button>
            </Link>
          ))}
        </div>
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

      <AnalyticsCharts
        dailyCost={dailyCost}
        tokensByModel={tokensByModel}
        costByProvider={costByProvider}
      />
    </div>
  );
}
