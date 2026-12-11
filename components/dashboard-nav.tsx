"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  Activity,
  BookOpen,
  CreditCard,
  DollarSign,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const navItems = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/usage", label: "Usage Logs", icon: Activity },
  { href: "/dashboard/customers", label: "Customers", icon: Users },
  { href: "/dashboard/billing", label: "Billing & Ledger", icon: CreditCard },
  { href: "/dashboard/pricing", label: "Model Pricing", icon: DollarSign },
  { href: "/dashboard/keys", label: "API Keys", icon: KeyRound },
  { href: "/docs", label: "API Docs", icon: BookOpen },
];

export function DashboardNav({
  developerEmail,
}: {
  developerEmail: string;
}) {
  const pathname = usePathname();

  return (
    <aside className="flex w-64 flex-col border-r bg-slate-50/70">
      <div className="flex h-16 items-center border-b px-6">
        <Link href="/dashboard" className="flex items-center gap-2 font-bold text-lg">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground text-xs">
            AI
          </span>
          <span>AIUsage</span>
        </Link>
      </div>

      <nav className="flex-1 space-y-1 p-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/dashboard"
              ? pathname === "/dashboard"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t p-4">
        <p className="truncate text-xs text-muted-foreground mb-2">
          {developerEmail}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="w-full justify-start gap-2"
          onClick={() => signOut({ callbackUrl: "/login" })}
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </Button>
      </div>
    </aside>
  );
}
