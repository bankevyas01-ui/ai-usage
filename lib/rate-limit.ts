import { AppError } from "./errors";

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateLimitBucket>();

const DEFAULT_WINDOW_MS = 60_000; // 1 minute
const DEFAULT_MAX_REQUESTS = 120; // 120 requests per minute

export function checkRateLimit(
  identifier: string,
  maxRequests: number = DEFAULT_MAX_REQUESTS,
  windowMs: number = DEFAULT_WINDOW_MS
): { remaining: number; resetAt: number } {
  const now = Date.now();
  const existing = buckets.get(identifier);

  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowMs;
    buckets.set(identifier, { count: 1, resetAt });
    return { remaining: maxRequests - 1, resetAt };
  }

  if (existing.count >= maxRequests) {
    const retryAfterSec = Math.ceil((existing.resetAt - now) / 1000);
    throw new AppError(
      "rate_limit_exceeded",
      `Rate limit exceeded. Retry after ${retryAfterSec}s.`,
      429,
      { retryAfter: retryAfterSec }
    );
  }

  existing.count += 1;
  return { remaining: maxRequests - existing.count, resetAt: existing.resetAt };
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}
