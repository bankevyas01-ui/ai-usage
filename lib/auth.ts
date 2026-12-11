import { createHash, randomBytes } from "crypto";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { getServerSession } from "next-auth";
import { prisma } from "./db";
import { AppError } from "./errors";
import { verifyPassword, hashPassword } from "./password";
import { DEFAULT_MODEL_PRICING } from "./pricing-defaults";

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex");
}

export function generateApiKey(): {
  rawKey: string;
  keyHash: string;
  keyPrefix: string;
} {
  const randomPart = randomBytes(16).toString("hex"); // 32 chars
  const rawKey = `aiu_live_${randomPart}`;
  const keyHash = hashApiKey(rawKey);
  const keyPrefix = rawKey.slice(0, 8);
  return { rawKey, keyHash, keyPrefix };
}

export interface AuthenticatedApiKey {
  developerId: string;
  apiKeyId: string;
}

export async function authenticateApiKey(
  request: Request
): Promise<AuthenticatedApiKey> {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AppError(
      "unauthorized",
      "Missing or invalid Authorization header. Expected Bearer <api_key>.",
      401
    );
  }

  const rawKey = authHeader.slice("Bearer ".length).trim();
  if (!rawKey) {
    throw new AppError("unauthorized", "API key is required.", 401);
  }

  const keyHash = hashApiKey(rawKey);
  const apiKey = await prisma.apiKey.findUnique({
    where: { keyHash },
    select: {
      id: true,
      developerId: true,
      lastUsedAt: true,
      revokedAt: true,
    },
  });

  if (!apiKey) {
    throw new AppError("unauthorized", "Invalid API key.", 401);
  }

  if (apiKey.revokedAt !== null) {
    throw new AppError("api_key_revoked", "API key has been revoked.", 401);
  }

  // Throttle lastUsedAt updates to at most once every 5 minutes per key
  const fiveMinutesMs = 5 * 60 * 1000;
  if (
    !apiKey.lastUsedAt ||
    Date.now() - apiKey.lastUsedAt.getTime() > fiveMinutesMs
  ) {
    await prisma.apiKey.update({
      where: { id: apiKey.id },
      data: { lastUsedAt: new Date() },
    });
  }

  return {
    developerId: apiKey.developerId,
    apiKeyId: apiKey.id,
  };
}

export async function ensureDeveloperExists(params: {
  authId: string;
  email: string;
  name?: string | null;
  passwordHash?: string | null;
}) {
  const existing = await prisma.developer.findUnique({
    where: { authId: params.authId },
  });
  if (existing) {
    return existing;
  }

  return prisma.$transaction(async (tx) => {
    const dev = await tx.developer.create({
      data: {
        authId: params.authId,
        email: params.email,
        name: params.name ?? null,
        passwordHash: params.passwordHash ?? null,
      },
    });

    await tx.modelPricing.createMany({
      data: DEFAULT_MODEL_PRICING.map((p) => ({
        developerId: dev.id,
        provider: p.provider,
        model: p.model,
        inputPricePer1K: p.inputPricePer1K,
        outputPricePer1K: p.outputPricePer1K,
        currency: p.currency,
      })),
      skipDuplicates: true,
    });

    return dev;
  });
}

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "Email & Password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        name: { label: "Name", type: "text" },
        mode: { label: "Mode", type: "text" },
      },
      async authorize(credentials) {
        const email = credentials?.email?.trim().toLowerCase();
        const password = credentials?.password;
        if (!email || !password) {
          return null;
        }

        const existing = await prisma.developer.findUnique({
          where: { email },
        });

        if (credentials?.mode === "signup") {
          if (existing) {
            throw new Error("An account with this email already exists.");
          }
          const created = await ensureDeveloperExists({
            authId: `local:${email}`,
            email,
            name: credentials.name?.trim() || email.split("@")[0],
            passwordHash: hashPassword(password),
          });
          return {
            id: created.id,
            email: created.email,
            name: created.name ?? created.email,
          };
        }

        if (!existing || !existing.passwordHash) {
          return null;
        }

        const valid = verifyPassword(password, existing.passwordHash);
        if (!valid) {
          return null;
        }

        return {
          id: existing.id,
          email: existing.email,
          name: existing.name ?? existing.email,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.developerId = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.developerId) {
        (session.user as { id?: string }).id = token.developerId as string;
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

export async function getCurrentDeveloper() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  const developerId = (session?.user as { id?: string } | undefined)?.id;

  if (!email) {
    return null;
  }

  if (developerId) {
    const dev = await prisma.developer.findUnique({
      where: { id: developerId },
    });
    if (dev) return dev;
  }

  // Auto-create developer on first login if authenticated via external/session provider
  return ensureDeveloperExists({
    authId: `auth:${email}`,
    email,
    name: session?.user?.name ?? null,
  });
}
