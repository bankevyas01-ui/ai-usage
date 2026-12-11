"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function AlertSettingsForm({
  initialEmail,
  initialThreshold,
}: {
  initialEmail: string;
  initialThreshold: string;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [threshold, setThreshold] = useState(initialThreshold);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/dashboard/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lowBalanceEmail: email.trim(),
          alertThreshold: threshold,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(data.message ?? "Failed to update alert settings.");
      } else {
        setStatus("Alert settings saved.");
      }
    } catch {
      setStatus("Network error while saving settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Low Balance Alert Settings</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={handleSave}
          className="grid gap-4 sm:grid-cols-3 sm:items-end"
        >
          <div className="space-y-1">
            <label className="text-xs font-medium">Alert Email</label>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">
              Threshold (USD)
            </label>
            <Input
              type="number"
              step="any"
              min="0"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              required
            />
          </div>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving..." : "Save Alert Settings"}
          </Button>
        </form>
        {status && (
          <p className="mt-2 text-xs text-muted-foreground">{status}</p>
        )}
      </CardContent>
    </Card>
  );
}
