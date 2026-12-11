import { Prisma, PrismaClient, WalletTransactionType } from "@prisma/client";
import { hashApiKey } from "../lib/auth";
import { hashPassword } from "../lib/password";
import { DEFAULT_MODEL_PRICING } from "../lib/pricing-defaults";

const prisma = new PrismaClient();

async function main() {
  const demoEmail = "demo@aiusage.dev";
  const demoPassword = "password123";
  const demoRawKey = "aiu_live_demo12345678901234567890123456";

  console.log("Seeding AIUsage database...");

  // 1. Upsert demo developer
  const developer = await prisma.developer.upsert({
    where: { email: demoEmail },
    update: {},
    create: {
      authId: `local:${demoEmail}`,
      email: demoEmail,
      name: "Demo Developer",
      passwordHash: hashPassword(demoPassword),
    },
  });

  // 1b. Seed default alert settings for demo developer
  await prisma.alertSettings.upsert({
    where: { developerId: developer.id },
    update: {},
    create: {
      developerId: developer.id,
      lowBalanceEmail: demoEmail,
      alertThreshold: new Prisma.Decimal("5.00000000"),
    },
  });

  // 2. Seed default model pricing
  for (const item of DEFAULT_MODEL_PRICING) {
    await prisma.modelPricing.upsert({
      where: {
        developerId_provider_model: {
          developerId: developer.id,
          provider: item.provider,
          model: item.model,
        },
      },
      update: {},
      create: {
        developerId: developer.id,
        provider: item.provider,
        model: item.model,
        inputPricePer1K: new Prisma.Decimal(item.inputPricePer1K),
        outputPricePer1K: new Prisma.Decimal(item.outputPricePer1K),
        currency: item.currency,
      },
    });
  }

  // 3. Seed demo API key
  const keyHash = hashApiKey(demoRawKey);
  await prisma.apiKey.upsert({
    where: { keyHash },
    update: {},
    create: {
      developerId: developer.id,
      name: "Demo Development Key",
      keyHash,
      keyPrefix: demoRawKey.slice(0, 8),
    },
  });

  // 4. Seed demo customer + wallet with $25.00 credits
  const existingCustomer = await prisma.customer.findUnique({
    where: {
      developerId_externalId: {
        developerId: developer.id,
        externalId: "cust_demo_001",
      },
    },
    include: { wallet: true },
  });

  if (!existingCustomer) {
    const initialBalance = new Prisma.Decimal("25.00000000");
    await prisma.customer.create({
      data: {
        developerId: developer.id,
        externalId: "cust_demo_001",
        email: "alice@example.com",
        name: "Alice Johnson",
        wallet: {
          create: {
            balance: initialBalance,
            currency: "USD",
            transactions: {
              create: {
                type: WalletTransactionType.TOPUP,
                amount: initialBalance,
                balanceAfter: initialBalance,
                referenceId: "seed_topup_001",
                description: "Initial demo credit",
              },
            },
          },
        },
      },
    });
  }

  console.log("Seed completed successfully!");
  console.log(`  Demo login: ${demoEmail} / ${demoPassword}`);
  console.log(`  Demo API Key: ${demoRawKey}`);
  console.log(`  Demo Customer externalId: cust_demo_001 ($25.00 balance)`);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
