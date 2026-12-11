import { Prisma } from "@prisma/client";
import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PricingManager } from "@/components/pricing-manager";

export default async function PricingPage() {
  const developer = await getCurrentDeveloper();
  if (!developer) return null;

  const pricing = await prisma.modelPricing.findMany({
    where: { developerId: developer.id },
    orderBy: [{ provider: "asc" }, { model: "asc" }],
  });

  const serialized = pricing.map((p) => ({
    id: p.id,
    provider: p.provider,
    model: p.model,
    inputPricePer1K: new Prisma.Decimal(p.inputPricePer1K).toString(),
    outputPricePer1K: new Prisma.Decimal(p.outputPricePer1K).toString(),
    currency: p.currency,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Model Pricing</h1>
        <p className="text-sm text-muted-foreground">
          Configure per-1K token rates used by <code>calculateCost()</code>{" "}
          when billing usage events.
        </p>
      </div>
      <PricingManager initialPricing={serialized} />
    </div>
  );
}
