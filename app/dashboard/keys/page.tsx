import { getCurrentDeveloper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { KeysManager } from "@/components/keys-manager";

export default async function ApiKeysPage() {
  const developer = await getCurrentDeveloper();
  if (!developer) return null;

  const keys = await prisma.apiKey.findMany({
    where: { developerId: developer.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      keyPrefix: true,
      lastUsedAt: true,
      revokedAt: true,
      createdAt: true,
    },
  });

  const serialized = keys.map((k) => ({
    id: k.id,
    name: k.name,
    keyPrefix: k.keyPrefix,
    lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
    revokedAt: k.revokedAt ? k.revokedAt.toISOString() : null,
    createdAt: k.createdAt.toISOString(),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">API Keys</h1>
        <p className="text-sm text-muted-foreground">
          Manage bearer tokens used to authenticate{" "}
          <code>/api/v1/*</code> requests. Keys are stored as SHA-256 hashes.
        </p>
      </div>
      <KeysManager initialKeys={serialized} />
    </div>
  );
}
