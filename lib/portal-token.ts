import { createHmac, timingSafeEqual } from "crypto";

function getSecret(): string {
  return process.env.NEXTAUTH_SECRET ?? "aiusage-dev-portal-secret";
}

export interface PortalTokenPayload {
  developerId: string;
  externalId: string;
}

export function createPortalToken(
  developerId: string,
  externalId: string
): string {
  const payload = Buffer.from(
    JSON.stringify({ developerId, externalId }),
    "utf8"
  ).toString("base64url");
  const sig = createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyPortalToken(token: string): PortalTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    sigBuf.length !== expectedBuf.length ||
    !timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as Partial<PortalTokenPayload>;
    if (
      typeof parsed.developerId === "string" &&
      typeof parsed.externalId === "string"
    ) {
      return {
        developerId: parsed.developerId,
        externalId: parsed.externalId,
      };
    }
    return null;
  } catch {
    return null;
  }
}
