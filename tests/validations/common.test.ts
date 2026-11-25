import { describe, expect, it } from "vitest";
import {
  emailField,
  idField,
  optionalText,
  passwordField,
  requiredText,
  urlField,
} from "@/validations/common";
import { db } from "@/lib/db";
import { AppError, rethrowPrismaError, toUserMessage } from "@/lib/errors";
import { Prisma } from "@prisma/client";

const firstError = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.error?.issues[0]?.message;

describe("common validators", () => {
  it("requiredText trims and rejects empty / whitespace-only strings", () => {
    const schema = requiredText("Name", 5);
    expect(schema.parse("  Ann  ")).toBe("Ann");
    expect(firstError(schema.safeParse(""))).toBe("Name is required.");
    expect(firstError(schema.safeParse("    "))).toBe("Name is required.");
    expect(firstError(schema.safeParse(undefined))).toBe("Name is required.");
    expect(firstError(schema.safeParse("abcdef"))).toBe("Name must be 5 characters or fewer.");
  });

  it("optionalText turns empty and missing values into null", () => {
    const schema = optionalText("Description", 10);
    expect(schema.parse("")).toBeNull();
    expect(schema.parse("   ")).toBeNull();
    expect(schema.parse(undefined)).toBeNull();
    expect(schema.parse(null)).toBeNull(); // client-validated output sent to the server
    expect(schema.safeParse(42).success).toBe(false);
    expect(schema.parse("  hi ")).toBe("hi");
    expect(schema.safeParse("x".repeat(11)).success).toBe(false);
  });

  it("emailField trims, lower-cases and validates", () => {
    expect(emailField.parse("  Jane.DOE@Example.COM ")).toBe("jane.doe@example.com");
    expect(firstError(emailField.safeParse(""))).toBe("Email is required.");
    expect(firstError(emailField.safeParse("not-an-email"))).toBe("Enter a valid email address.");
    expect(emailField.safeParse("a@b").success).toBe(false);
  });

  it("urlField accepts http(s) links with a domain and rejects others", () => {
    expect(urlField.parse("  https://developer.mozilla.org/en-US/  ")).toBe(
      "https://developer.mozilla.org/en-US/"
    );
    expect(urlField.safeParse("http://owasp.org").success).toBe(true);
    expect(firstError(urlField.safeParse(""))).toBe("URL is required.");
    for (const bad of ["javascript:alert(1)", "ftp://example.com", "example.com", "https://", "https://localhost"]) {
      expect(urlField.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("passwordField enforces 8..72 characters and does not trim", () => {
    expect(passwordField.parse("  spaced  ")).toBe("  spaced  ");
    expect(firstError(passwordField.safeParse("short"))).toBe("Password must be at least 8 characters.");
    expect(passwordField.safeParse("x".repeat(73)).success).toBe(false);
  });

  it("idField rejects empty ids", () => {
    expect(idField("Project").safeParse("").success).toBe(false);
    expect(idField("Project").parse(" abc ")).toBe("abc");
  });
});

describe("error helpers", () => {
  const prismaError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError("boom", { code, clientVersion: "test" });

  it("maps P2002 / P2003 / P2025 to friendly AppErrors", () => {
    expect(() => rethrowPrismaError(prismaError("P2002"), { unique: "Taken." })).toThrow("Taken.");
    expect(() => rethrowPrismaError(prismaError("P2003"))).toThrow(/linked to other data/);
    expect(() => rethrowPrismaError(prismaError("P2025"))).toThrow(/not found/);
  });

  it("re-throws unknown errors unchanged", () => {
    const original = new Error("other");
    expect(() => rethrowPrismaError(original)).toThrow(original);
  });

  it("toUserMessage hides unexpected error details", () => {
    expect(toUserMessage(new AppError("FORBIDDEN", "Nope."))).toBe("Nope.");
    expect(toUserMessage(new Error("secret internals"))).toBe("Something went wrong. Please try again.");
  });
});

describe("test database wiring", () => {
  it("uses prisma/test.db, not dev.db", async () => {
    const rows = await db.$queryRawUnsafe<{ file: string }[]>("PRAGMA database_list");
    expect(rows[0]?.file).toMatch(/test\.db$/);
  });
});
