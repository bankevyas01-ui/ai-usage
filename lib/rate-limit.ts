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
  ): RateLimitResult | Promise<RateLimitResult>;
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

export class UpstashRateLimiter implements RateLimiter {
  constructor(
    private readonly restUrl: string,
    private readonly restToken: string
  ) {}

  async check(
    identifier: string,
    maxRequests: number = DEFAULT_MAX_REQUESTS,
    windowMs: number = DEFAULT_WINDOW_MS
  ): Promise<RateLimitResult> {
    const windowKey = `rl:${identifier}:${Math.floor(Date.now() / windowMs)}`;
    const expireSec = Math.ceil(windowMs / 1000);

    const res = await fetch(`${this.restUrl}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.restToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", windowKey],
        ["EXPIRE", windowKey, expireSec, "NX"],
      ]),
    });

    if (!res.ok) {
      return { remaining: maxRequests, resetAt: Date.now() + windowMs };
    }

    const data = (await res.json()) as Array<{ result?: number }>;
    const count = Number(data?.[0]?.result ?? 1);
    const resetAt = (Math.floor(Date.now() / windowMs) + 1) * windowMs;

    if (count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
      throw new AppError(
        "rate_limit_exceeded",
        `Rate limit exceeded. Retry after ${retryAfterSec}s.`,
        429,
        { retryAfter: retryAfterSec }
      );
    }

    return { remaining: Math.max(0, maxRequests - count), resetAt };
  }
}

const inMemoryFallback = new InMemoryRateLimiter();

function createRateLimiter(): RateLimiter {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    return new UpstashRateLimiter(url, token);
  }
  return inMemoryFallback;
}

export const rateLimiter: RateLimiter = createRateLimiter();

export function checkRateLimit(
  identifier: string,
  maxRequests: number = DEFAULT_MAX_REQUESTS,
  windowMs: number = DEFAULT_WINDOW_MS
): RateLimitResult | Promise<RateLimitResult> {
  return rateLimiter.check(identifier, maxRequests, windowMs);
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") ?? "unknown";
}
