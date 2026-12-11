import { redirect } from "next/navigation";
import { getCurrentDeveloper } from "@/lib/auth";
import { DashboardNav } from "@/components/dashboard-nav";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const developer = await getCurrentDeveloper();
  if (!developer) {
    redirect("/login");
  }

  return (
    <div className="flex min-h-screen bg-white">
      <DashboardNav developerEmail={developer.email} />
      <main className="flex-1 overflow-y-auto bg-slate-50/40 p-8">
        <div className="mx-auto max-w-6xl space-y-6">{children}</div>
      </main>
    </div>
  );
}
