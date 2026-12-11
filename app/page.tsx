import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentDeveloper } from "@/lib/auth";
import { Button } from "@/components/ui/button";

export default async function HomePage() {
  const developer = await getCurrentDeveloper();
  if (developer) {
    redirect("/dashboard");
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-6 text-center">
      <div className="max-w-xl space-y-6">
        <div className="inline-flex items-center rounded-full border bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-sm">
          AIUsage – Smart AI Billing Platform (Phase 1)
        </div>
        <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
          Usage-based billing for AI developers
        </h1>
        <p className="text-base text-slate-600">
          Track LLM token consumption, calculate per-model costs with Decimal
          precision, and deduct credits atomically from customer wallets.
        </p>
        <div className="flex items-center justify-center gap-4">
          <Link href="/login">
            <Button size="lg">Sign in</Button>
          </Link>
          <Link href="/signup">
            <Button variant="outline" size="lg">
              Create account
            </Button>
          </Link>
        </div>
      </div>
    </main>
  );
}
