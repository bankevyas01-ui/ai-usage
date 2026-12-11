"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function PortalClient({
  token,
  initialEnabled,
  initialThreshold,
  initialAmount,
}: {
  token: string;
  initialEnabled: boolean;
  initialThreshold: string;
  initialAmount: string;
}) {
  const [topupAmount, setTopupAmount] = useState("25.00");
  const [toppingUp, setToppingUp] = useState(false);

  const [enabled, setEnabled] = useState(initialEnabled);
  const [threshold, setThreshold] = useState(initialThreshold);
  const [amount, setAmount] = useState(initialAmount);
  const [savingAuto, setSavingAuto] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleTopup(e: React.FormEvent) {
    e.preventDefault();
    setToppingUp(true);
    setMessage(null);
    try {
      const origin = window.location.origin;
      const res = await fetch(`/api/portal/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: topupAmount,
          successUrl: `${origin}/portal/${token}?status=success`,
          cancelUrl: `${origin}/portal/${token}?status=cancel`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.message ?? "Failed to create checkout session.");
        return;
      }
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
      }
    } catch {
      setMessage("Network error starting checkout.");
    } finally {
      setToppingUp(false);
    }
  }

  async function handleSaveAuto(e: React.FormEvent) {
    e.preventDefault();
    setSavingAuto(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/portal/${token}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled,
          threshold,
          amount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.message ?? "Failed to update auto top-up.");
      } else {
        setMessage("Auto top-up preferences saved.");
      }
    } catch {
      setMessage("Network error saving preferences.");
    } finally {
      setSavingAuto(false);
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Add Credits (Stripe Checkout)</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleTopup} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-medium">Amount (USD)</label>
              <Input
                type="number"
                step="0.01"
                min="5"
                value={topupAmount}
                onChange={(e) => setTopupAmount(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full" disabled={toppingUp}>
              {toppingUp ? "Redirecting to Stripe..." : "Top Up with Stripe"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Auto Top-Up Settings</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveAuto} className="space-y-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              Enable automatic wallet top-up
            </label>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">When below ($)</label>
                <Input
                  type="number"
                  step="any"
                  min="0"
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Top up ($)</label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
            </div>
            <Button
              type="submit"
              variant="outline"
              className="w-full"
              disabled={savingAuto}
            >
              {savingAuto ? "Saving..." : "Save Auto Top-Up"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {message && (
        <p className="md:col-span-2 text-sm text-primary font-medium">
          {message}
        </p>
      )}
    </div>
  );
}
