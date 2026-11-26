/**
 * Login rate limiting (S2).
 *
 * Counts FAILED logins per "email + client IP". After MAX_FAILED_ATTEMPTS
 * failures inside WINDOW_MS, further attempts for that pair are refused
 * (even with the right password) until the oldest failure is older than the
 * window. A successful login clears the counter.
 *
 * Limits of this MVP version (documented in the README):
 * - IN MEMORY: the counters reset when the server restarts.
 * - PER PROCESS: several server instances each keep their own counters.
 *   A production deployment should use a shared store (e.g. Redis).
 * - The IP comes from the X-Forwarded-For header. Next.js only fills it in
 *   when the client did not send one, so the app must run behind a proxy that
 *   overwrites/appends it; otherwise a client can change its "IP" freely.
 *
 * Node-only module (it is imported by authorize() and loginAction, never by
 * the middleware).
 */
export const MAX_FAILED_ATTEMPTS = 5;
export const WINDOW_MS = 15 * 60 * 1000;

/** Generic: says nothing about whether the account exists. */
export const TOO_MANY_ATTEMPTS_MESSAGE = "Too many attempts. Try again later.";

/** Do not let the map grow without limit if someone sprays many emails. */
const MAX_TRACKED_KEYS = 10_000;

// Kept on globalThis so the server action and the Auth.js route handler share
// ONE store even if the bundler loads this module twice.
const globalStore = globalThis as unknown as { loginFailures?: Map<string, number[]> };
const failures: Map<string, number[]> = (globalStore.loginFailures ??= new Map());

/** The client IP: the LAST X-Forwarded-For entry (added by the closest proxy). */
export function clientIpFromHeaders(headers: Pick<Headers, "get"> | undefined | null): string {
  const forwarded = headers?.get("x-forwarded-for");
  const last = forwarded?.split(",").map((part) => part.trim()).filter(Boolean).pop();
  return last || headers?.get("x-real-ip")?.trim() || "unknown";
}

export function loginAttemptKey(email: string, ip: string): string {
  return `${email.trim().toLowerCase()}|${ip}`;
}

function recentFailures(key: string, now: number): number[] {
  const recent = (failures.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length) failures.set(key, recent);
  else failures.delete(key);
  return recent;
}

export function isLoginBlocked(key: string, now: number = Date.now()): boolean {
  return recentFailures(key, now).length >= MAX_FAILED_ATTEMPTS;
}

export function recordLoginFailure(key: string, now: number = Date.now()): void {
  const recent = recentFailures(key, now);
  failures.set(key, [...recent, now].slice(-MAX_FAILED_ATTEMPTS));
  if (failures.size > MAX_TRACKED_KEYS) {
    for (const k of failures.keys()) recentFailures(k, now); // drop expired entries
    while (failures.size > MAX_TRACKED_KEYS) {
      const oldest = failures.keys().next().value;
      if (oldest === undefined) break;
      failures.delete(oldest);
    }
  }
}

export function clearLoginFailures(key: string): void {
  failures.delete(key);
}

/** Tests only. */
export function resetLoginRateLimit(): void {
  failures.clear();
}
