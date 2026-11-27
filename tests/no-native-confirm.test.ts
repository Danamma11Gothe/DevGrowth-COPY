import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Lint-style safety net: the browser's built-in confirm box is not accessible
 * enough and does not match the app, so every "are you sure?" must use
 * ConfirmDialog / ConfirmButton (src/components/ui/confirm-dialog.tsx).
 *
 * How false positives are avoided:
 * - WINDOW_CALL only matches confirm called on the global objects
 *   (window / globalThis / self), not some other object's confirm method.
 * - BARE_CALL uses a lookbehind: "confirm" must not follow a letter, digit,
 *   _, $ or ".", so onConfirm(, handleConfirm(, useConfirm( and
 *   dialog.confirm( do not match. The match is case-sensitive, so
 *   ConfirmButton / ConfirmDialog never match either.
 * - Props such as confirmLabel= or dialog={...} have no "(" after confirm.
 * - Comments are removed first, so prose like "destructive confirm (solid red)"
 *   in a doc comment is not counted. "//" right after ":" or a quote is kept,
 *   so URLs such as https://… are not treated as comments.
 */
const ROOT = path.resolve(__dirname, "..", "src");
const WINDOW_CALL = /\b(?:window|globalThis|self)\s*\.\s*confirm\s*\(/;
const BARE_CALL = /(?<![\w$.])confirm\s*\(/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry) ? [full] : [];
  });
}

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

function usesNativeConfirm(source: string): boolean {
  const code = withoutComments(source);
  return WINDOW_CALL.test(code) || BARE_CALL.test(code);
}

describe("no native confirm boxes", () => {
  it("the patterns catch real calls and ignore look-alikes", () => {
    for (const bad of ["window.confirm(`Delete?`)", "if (!confirm('x')) return;", "globalThis.confirm(x)", "self . confirm (x)"]) {
      expect(usesNativeConfirm(bad), bad).toBe(true);
    }
    for (const ok of [
      "onConfirm()",
      "handleConfirm(id)",
      "useConfirm()",
      "dialog.confirm()",
      "<ConfirmButton dialog={{ confirmLabel: 'Delete' }} />",
      "const confirmed = true;",
      "/** danger: final, destructive confirm (solid red) */",
      "// never use window.confirm( here",
    ]) {
      expect(usesNativeConfirm(ok), ok).toBe(false);
    }
  });

  it("finds the source files", () => {
    expect(sourceFiles(ROOT).length).toBeGreaterThan(50);
  });

  it("no file under src calls window.confirm( or a bare confirm(", () => {
    const offenders = sourceFiles(ROOT)
      .filter((file) => usesNativeConfirm(readFileSync(file, "utf8")))
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
  });
});
