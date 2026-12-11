"use client";

import { useState } from "react";
import { Save } from "lucide-react";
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

export interface PricingItem {
  id: string;
  provider: string;
  model: string;
  inputPricePer1K: string;
  outputPricePer1K: string;
  currency: string;
}

export function PricingManager({
  initialPricing,
}: {
  initialPricing: PricingItem[];
}) {
  const [items, setItems] = useState<PricingItem[]>(initialPricing);
  const [provider, setProvider] = useState("openai");
  const [model, setModel] = useState("");
  const [inputPrice, setInputPrice] = useState("");
  const [outputPrice, setOutputPrice] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const res = await fetch("/api/dashboard/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          model: model.trim(),
          inputPricePer1K: inputPrice,
          outputPricePer1K: outputPrice,
          currency: "USD",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? "Failed to save pricing.");
        return;
      }

      const saved: PricingItem = data.pricing;
      setItems((prev) => {
        const idx = prev.findIndex(
          (p) => p.provider === saved.provider && p.model === saved.model
        );
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = saved;
          return copy;
        }
        return [...prev, saved];
      });

      setModel("");
      setInputPrice("");
      setOutputPrice("");
    } catch {
      setError("Network error while saving pricing.");
    } finally {
      setSaving(false);
    }
  }

  function loadIntoForm(item: PricingItem) {
    setProvider(item.provider);
    setModel(item.model);
    setInputPrice(item.inputPricePer1K);
    setOutputPrice(item.outputPricePer1K);
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Add or Update Model Pricing</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleSave}
            className="grid gap-4 sm:grid-cols-5 sm:items-end"
          >
            <div className="space-y-1">
              <label className="text-xs font-medium">Provider</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
              >
                <option value="openai">openai</option>
                <option value="anthropic">anthropic</option>
                <option value="google">google</option>
                <option value="custom">custom</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Model</label>
              <Input
                placeholder="gpt-4o"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Input / 1K (USD)</label>
              <Input
                type="number"
                step="any"
                min="0"
                placeholder="0.0025"
                value={inputPrice}
                onChange={(e) => setInputPrice(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Output / 1K (USD)</label>
              <Input
                type="number"
                step="any"
                min="0"
                placeholder="0.0100"
                value={outputPrice}
                onChange={(e) => setOutputPrice(e.target.value)}
                required
              />
            </div>

            <Button type="submit" disabled={saving}>
              <Save className="mr-2 h-4 w-4" />
              {saving ? "Saving..." : "Save"}
            </Button>
          </form>

          {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Configured Model Pricing</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Input / 1K Tokens</TableHead>
                <TableHead>Output / 1K Tokens</TableHead>
                <TableHead>Currency</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">{item.provider}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {item.model}
                  </TableCell>
                  <TableCell>${item.inputPricePer1K}</TableCell>
                  <TableCell>${item.outputPricePer1K}</TableCell>
                  <TableCell>{item.currency}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => loadIntoForm(item)}
                    >
                      Edit
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
