import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { REDIS_TIMEOUT_MS, SITE_LIMIT, VISITOR_LIMIT } from './ai-limits';

export type RateLimitDecision =
  | { status: 'allowed' }
  | { status: 'visitor_limited'; retryAfterSeconds: number }
  | { status: 'site_limited'; retryAfterSeconds: number }
  | { status: 'unavailable' };

type Limiters = { visitor: Ratelimit; site: Ratelimit };

// Created once and reused, so each limiter's in-memory block list survives between
// requests on a warm instance. Never created at import time: the build has no env vars.
let limiters: Limiters | null = null;

export function resetRateLimitersForTests(): void {
  limiters = null;
}

function getLimiters(): Limiters | null {
  if (limiters) return limiters;

  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;

  // retry: false so an unreachable Redis fails fast instead of hitting the limiter timeout.
  const redis = new Redis({ url, token, retry: false });
  const prefix = `cc-genbi:${process.env.VERCEL_ENV ?? 'local'}`;

  limiters = {
    visitor: new Ratelimit({
      redis,
      limiter: Ratelimit.fixedWindow(VISITOR_LIMIT.calls, VISITOR_LIMIT.window),
      prefix: `${prefix}:visitor`,
      timeout: REDIS_TIMEOUT_MS,
      ephemeralCache: new Map<string, number>(),
    }),
    site: new Ratelimit({
      redis,
      limiter: Ratelimit.fixedWindow(SITE_LIMIT.calls, SITE_LIMIT.window),
      prefix: `${prefix}:site`,
      timeout: REDIS_TIMEOUT_MS,
      ephemeralCache: new Map<string, number>(),
    }),
  };
  return limiters;
}

type LimiterOutcome =
  | { kind: 'allowed' }
  | { kind: 'limited'; retryAfterSeconds: number }
  | { kind: 'unavailable' };

async function consume(limiter: Ratelimit, identifier: string): Promise<LimiterOutcome> {
  try {
    const result = await limiter.limit(identifier);
    // An unreachable Redis is reported as success: true with reason "timeout".
    if (result.reason === 'timeout') return { kind: 'unavailable' };
    if (result.success === true) return { kind: 'allowed' };
    if (result.success === false && Number.isFinite(result.reset)) {
      const retryAfterSeconds = Math.max(1, Math.ceil((result.reset - Date.now()) / 1000));
      return { kind: 'limited', retryAfterSeconds };
    }
    return { kind: 'unavailable' };
  } catch (error) {
    // Name only: error messages can contain request details.
    console.error('AI rate limiter failed:', error instanceof Error ? error.name : 'unknown error');
    return { kind: 'unavailable' };
  }
}

// Visitor first, so a blocked visitor never uses up the site limit.
export async function checkAiRateLimits(visitorKey: string): Promise<RateLimitDecision> {
  const activeLimiters = getLimiters();
  if (!activeLimiters) return { status: 'unavailable' };

  const visitor = await consume(activeLimiters.visitor, visitorKey);
  if (visitor.kind === 'unavailable') return { status: 'unavailable' };
  if (visitor.kind === 'limited') {
    return { status: 'visitor_limited', retryAfterSeconds: visitor.retryAfterSeconds };
  }

  const site = await consume(activeLimiters.site, 'site');
  if (site.kind === 'unavailable') return { status: 'unavailable' };
  if (site.kind === 'limited') {
    return { status: 'site_limited', retryAfterSeconds: site.retryAfterSeconds };
  }
  return { status: 'allowed' };
}
