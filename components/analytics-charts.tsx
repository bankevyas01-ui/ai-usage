"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface DailyCostPoint {
  date: string;
  cost: number;
}

export interface ModelTokenPoint {
  model: string;
  tokens: number;
}

export interface ProviderCostPoint {
  provider: string;
  cost: number;
}

const PIE_COLORS = ["#2563eb", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444"];

export function AnalyticsCharts({
  dailyCost,
  tokensByModel,
  costByProvider,
}: {
  dailyCost: DailyCostPoint[];
  tokensByModel: ModelTokenPoint[];
  costByProvider: ProviderCostPoint[];
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Daily Usage Cost (USD)</CardTitle>
        </CardHeader>
        <CardContent className="h-72">
          {dailyCost.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              No usage data in this date range.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dailyCost}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="cost"
                  stroke="#2563eb"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tokens by Model</CardTitle>
        </CardHeader>
        <CardContent className="h-72">
          {tokensByModel.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              No model token data yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={tokensByModel}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="model" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="tokens" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cost by Provider (USD)</CardTitle>
        </CardHeader>
        <CardContent className="h-72">
          {costByProvider.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              No provider cost data yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={costByProvider}
                  dataKey="cost"
                  nameKey="provider"
                  cx="50%"
                  cy="50%"
                  outerRadius={85}
                  label
                >
                  {costByProvider.map((entry, idx) => (
                    <Cell
                      key={entry.provider}
                      fill={PIE_COLORS[idx % PIE_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
