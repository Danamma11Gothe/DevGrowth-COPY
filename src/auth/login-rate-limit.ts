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
const globalStore = globalThis as unknown as { rateLimitStores?: Map<string, Map<string, number[]>> };
const stores: Map<string, Map<string, number[]>> = (globalStore.rateLimitStores ??= new Map());

/**
 * A sliding-window counter: at most `max` recorded events per key within
 * `windowMs`. Each limiter has its own store (login failures, registrations, ...).
 * Same limits as above: in memory, per process.
 */
export type RateLimiter = {
  isBlocked(key: string, now?: number): boolean;
  record(key: string, now?: number): void;
  clear(key: string): void;
  reset(): void;
};

export function createRateLimiter(name: string, max: number, windowMs: number): RateLimiter {
  let store = stores.get(name);
  if (!store) {
    store = new Map();
    stores.set(name, store);
  }
  const events = store;

  function recent(key: string, now: number): number[] {
    const kept = (events.get(key) ?? []).filter((time) => now - time < windowMs);
    if (kept.length) events.set(key, kept);
    else events.delete(key);
    return kept;
  }

  return {
    isBlocked: (key, now = Date.now()) => recent(key, now).length >= max,
    record(key, now = Date.now()) {
      events.set(key, [...recent(key, now), now].slice(-max));
      if (events.size > MAX_TRACKED_KEYS) {
        for (const k of events.keys()) recent(k, now); // drop expired entries
        while (events.size > MAX_TRACKED_KEYS) {
          const oldest = events.keys().next().value;
          if (oldest === undefined) break;
          events.delete(oldest);
        }
      }
    },
    clear: (key) => void events.delete(key),
    reset: () => events.clear(),
  };
}

/** Failed logins: 5 per email + IP in 15 minutes. */
const loginFailures = createRateLimiter("login-failures", MAX_FAILED_ATTEMPTS, WINDOW_MS);

/** The client IP: the LAST X-Forwarded-For entry (added by the closest proxy). */
export function clientIpFromHeaders(headers: Pick<Headers, "get"> | undefined | null): string {
  const forwarded = headers?.get("x-forwarded-for");
  const last = forwarded?.split(",").map((part) => part.trim()).filter(Boolean).pop();
  return last || headers?.get("x-real-ip")?.trim() || "unknown";
}

export function loginAttemptKey(email: string, ip: string): string {
  return `${email.trim().toLowerCase()}|${ip}`;
}

export function isLoginBlocked(key: string, now: number = Date.now()): boolean {
  return loginFailures.isBlocked(key, now);
}

export function recordLoginFailure(key: string, now: number = Date.now()): void {
  loginFailures.record(key, now);
}

export function clearLoginFailures(key: string): void {
  loginFailures.clear(key);
}

/** Tests only. */
export function resetLoginRateLimit(): void {
  loginFailures.reset();
}

/** Self-registration: at most 5 account-creation attempts per IP per hour. */
export const MAX_REGISTRATIONS_PER_HOUR = 5;
export const registrationLimiter = createRateLimiter("registrations", MAX_REGISTRATIONS_PER_HOUR, 60 * 60 * 1000);
