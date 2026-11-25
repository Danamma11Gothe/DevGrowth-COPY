import { PrismaClient, Role } from "@prisma/client";
import { hashPassword } from "../src/auth/password";

const prisma = new PrismaClient();

const categories = [
  { name: "Error Handling", description: "Missing or weak handling of failures and exceptions." },
  { name: "Null Safety", description: "Unchecked null or undefined values." },
  { name: "Testing", description: "Missing, weak, or flaky tests." },
  { name: "Code Reusability", description: "Duplicated code that should be shared." },
  { name: "API Handling", description: "Incorrect or fragile API calls and responses." },
  { name: "Naming Conventions", description: "Unclear or inconsistent names." },
  { name: "Input Validation", description: "Missing checks on user or external input." },
  { name: "Performance", description: "Slow or wasteful code." },
  { name: "Security", description: "Vulnerabilities and unsafe practices." },
];

async function main() {
  // 1. Mistake categories
  for (const category of categories) {
    await prisma.mistakeCategory.upsert({
      where: { name: category.name },
      update: {},
      create: category,
    });
  }
  console.log(`Seeded ${categories.length} mistake categories.`);

  // 2. First admin user
  const name = process.env.SEED_ADMIN_NAME;
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (!name || !email || !password) {
    throw new Error(
      "Set SEED_ADMIN_NAME, SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env"
    );
  }
  if (password.length < 8) {
    throw new Error("SEED_ADMIN_PASSWORD must be at least 8 characters.");
  }

  await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      name,
      email,
      passwordHash: await hashPassword(password),
      role: Role.ADMIN,
    },
  });
  console.log(`Admin user ready: ${email}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });