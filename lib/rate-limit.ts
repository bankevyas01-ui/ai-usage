import { AppError } from "./errors";

export interface RateLimitResult {
  remaining: number;
  resetAt: number;
}

export interface RateLimiter {
  check(
    identifier: string,
    maxRequests?: number,
    windowMs?: number
  ): RateLimitResult;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const DEFAULT_WINDOW_MS = 60_000; // 1 minute
const DEFAULT_MAX_REQUESTS = 120; // 120 requests per minute

export class InMemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();

  private pruneExpired(now: number): void {
    this.buckets.forEach((bucket, key) => {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
      }
    });
  }

  check(
    identifier: string,
    maxRequests: number = DEFAULT_MAX_REQUESTS,
    windowMs: number = DEFAULT_WINDOW_MS
  ): RateLimitResult {
    const now = Date.now();
    if (this.buckets.size > 500) {
      this.pruneExpired(now);
    }

    const existing = this.buckets.get(identifier);

    if (!existing || existing.resetAt <= now) {
      const resetAt = now + windowMs;
      this.buckets.set(identifier, { count: 1, resetAt });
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
    return {
      remaining: maxRequests - existing.count,
      resetAt: existing.resetAt,
    };
  }
}

export const rateLimiter: RateLimiter = new InMemoryRateLimiter();

export function checkRateLimit(
  identifier: string,
  maxRequests: number = DEFAULT_MAX_REQUESTS,
  windowMs: number = DEFAULT_WINDOW_MS
): RateLimitResult {
  return rateLimiter.check(identifier, maxRequests, windowMs);
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}
