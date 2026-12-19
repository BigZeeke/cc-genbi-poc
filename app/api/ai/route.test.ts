import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createMessage: vi.fn(),
  visitorLimit: vi.fn(),
  siteLimit: vi.fn(),
  fixedWindow: vi.fn(),
  redisConstructed: vi.fn(),
  ratelimitConfigs: [] as Array<{ prefix: string; timeout: number; ephemeralCache: Map<string, number> }>,
}));

vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: mocks.createMessage };
  },
}));

vi.mock('@upstash/redis', () => ({
  Redis: class {
    constructor(config: unknown) { mocks.redisConstructed(config); }
  },
}));

vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: class {
    static fixedWindow = mocks.fixedWindow;
    private readonly config: { prefix: string };
    constructor(config: { prefix: string; timeout: number; ephemeralCache: Map<string, number> }) {
      this.config = config;
      mocks.ratelimitConfigs.push(config);
    }
    limit(identifier: string) {
      return this.config.prefix.endsWith(':visitor')
        ? mocks.visitorLimit(identifier)
        : mocks.siteLimit(identifier);
    }
  },
}));

import { POST } from './route';
import { resetRateLimitersForTests } from '@/lib/rate-limit';

const FAKE_TOKEN = 'fake-token-for-tests';
const VISITOR_IP = '203.0.113.7';
const NOW = new Date('2026-12-19T12:00:00Z').getTime();

const allowed = () => ({ success: true, limit: 1, remaining: 1, reset: NOW + 1000, pending: Promise.resolve() });
const blocked = (secondsLeft: number, reason?: string) => ({
  success: false, limit: 1, remaining: 0, reset: NOW + secondsLeft * 1000, pending: Promise.resolve(), reason,
});
const timedOut = () => ({ success: true, limit: 0, remaining: 0, reset: 0, pending: Promise.resolve(), reason: 'timeout' });

function makeRequest(body: unknown, ip: string = VISITOR_IP): NextRequest {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new NextRequest('http://localhost/api/ai', {
    method: 'POST',
    headers: { 'x-vercel-forwarded-for': ip },
    body: text,
  });
}

function expectNothingCalled() {
  expect(mocks.createMessage).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.ratelimitConfigs.length = 0;
  resetRateLimitersForTests();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv('KV_REST_API_URL', 'https://fake-redis.invalid');
  vi.stubEnv('KV_REST_API_TOKEN', FAKE_TOKEN);
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network call in a test'); }));
  mocks.visitorLimit.mockResolvedValue(allowed());
  mocks.siteLimit.mockResolvedValue(allowed());
  mocks.fixedWindow.mockReturnValue('fixed-window-algorithm');
  mocks.createMessage.mockResolvedValue({ content: [{ type: 'text', text: 'SELECT 1' }] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('POST /api/ai: allowed requests', () => {
  it('answers a sql request, checking the visitor limit before the site limit', async () => {
    const order: string[] = [];
    mocks.visitorLimit.mockImplementation(async () => { order.push('visitor'); return allowed(); });
    mocks.siteLimit.mockImplementation(async () => { order.push('site'); return allowed(); });

    const response = await POST(makeRequest({ mode: 'sql', question: 'How many contacts?' }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sql: 'SELECT 1' });
    expect(order).toEqual(['visitor', 'site']);
    expect(mocks.createMessage).toHaveBeenCalledTimes(1);
  });

  it('answers a narrative request with results', async () => {
    mocks.createMessage.mockResolvedValue({ content: [{ type: 'text', text: 'Looks fine.' }] });
    const response = await POST(makeRequest({ mode: 'narrative', question: 'x', results: [{ nps: 10 }] }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ narrative: 'Looks fine.' });
    expect(mocks.createMessage).toHaveBeenCalledTimes(1);
  });

  it('answers a suggestions request', async () => {
    mocks.createMessage.mockResolvedValue({ content: [{ type: 'text', text: '["a","b","c"]' }] });
    const response = await POST(makeRequest({ mode: 'suggestions', question: 'x' }));
    expect(await response.json()).toEqual({ suggestions: ['a', 'b', 'c'] });
  });

  it('builds the limiters with fixedWindow and the shared constants', async () => {
    await POST(makeRequest({ mode: 'sql', question: 'x' }));
    expect(mocks.fixedWindow).toHaveBeenCalledWith(30, '1 h');
    expect(mocks.fixedWindow).toHaveBeenCalledWith(300, '1 d');
    expect(mocks.redisConstructed).toHaveBeenCalledWith({
      url: 'https://fake-redis.invalid', token: FAKE_TOKEN, retry: false,
    });
  });

  it('keeps preview and production counts under different key prefixes', async () => {
    await POST(makeRequest({ mode: 'sql', question: 'x' }));
    resetRateLimitersForTests();
    vi.stubEnv('VERCEL_ENV', 'production');
    await POST(makeRequest({ mode: 'sql', question: 'x' }));
    const prefixes = mocks.ratelimitConfigs.map(config => config.prefix);
    expect(prefixes).toEqual([
      'cc-genbi:preview:visitor', 'cc-genbi:preview:site',
      'cc-genbi:production:visitor', 'cc-genbi:production:site',
    ]);
  });

  it('keeps one limiter set between requests and gives each limiter its own cache', async () => {
    await POST(makeRequest({ mode: 'sql', question: 'x' }));
    await POST(makeRequest({ mode: 'sql', question: 'x' }));
    expect(mocks.ratelimitConfigs).toHaveLength(2);
    const [visitorConfig, siteConfig] = mocks.ratelimitConfigs;
    expect(visitorConfig.ephemeralCache).toBeInstanceOf(Map);
    expect(visitorConfig.ephemeralCache).not.toBe(siteConfig.ephemeralCache);
  });

  it('does not leak limiter state between resets', async () => {
    await POST(makeRequest({ mode: 'sql', question: 'x' }));
    const firstCache = mocks.ratelimitConfigs[0].ephemeralCache;
    resetRateLimitersForTests();
    await POST(makeRequest({ mode: 'sql', question: 'x' }));
    expect(mocks.ratelimitConfigs).toHaveLength(4);
    expect(mocks.ratelimitConfigs[2].ephemeralCache).not.toBe(firstCache);
  });
});

describe('POST /api/ai: bad requests', () => {
  const badBodies: Array<[string, unknown]> = [
    ['oversized question', { mode: 'sql', question: 'a'.repeat(501) }],
    ['empty question', { mode: 'sql', question: '   ' }],
    ['too many result rows', { mode: 'narrative', question: 'x', results: Array.from({ length: 21 }, () => ({ a: 1 })) }],
    ['too many result bytes', { mode: 'narrative', question: 'x', results: [{ note: '€'.repeat(6000) }] }],
    ['results in sql mode', { mode: 'sql', question: 'x', results: [] }],
    ['bad JSON', '{not json'],
    ['bad mode', { mode: 'delete', question: 'x' }],
    ['oversized raw body', ' '.repeat(20_001)],
  ];

  it.each(badBodies)('returns 400 for %s without using Redis or the AI', async (_name, body) => {
    const response = await POST(makeRequest(body));
    expect(response.status).toBe(400);
    expectNothingCalled();
    expect(mocks.visitorLimit).not.toHaveBeenCalled();
    expect(mocks.siteLimit).not.toHaveBeenCalled();
  });
});

describe('POST /api/ai: limits', () => {
  it('returns 429 with Retry-After when the visitor is over the limit, without touching the site limit', async () => {
    mocks.visitorLimit.mockResolvedValue(blocked(120));
    const response = await POST(makeRequest({ mode: 'sql', question: 'x' }));
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('120');
    expect((await response.json()).error).toMatch(/hourly limit/);
    expect(mocks.siteLimit).not.toHaveBeenCalled();
    expectNothingCalled();
  });

  it('returns 429 with Retry-After when the site is over the limit', async () => {
    mocks.siteLimit.mockResolvedValue(blocked(3 * 3600));
    const response = await POST(makeRequest({ mode: 'sql', question: 'x' }));
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe(String(3 * 3600));
    expect((await response.json()).error).toMatch(/daily limit/);
    expectNothingCalled();
  });

  it('rounds Retry-After up and never sends less than 1', async () => {
    mocks.visitorLimit.mockResolvedValue({ ...blocked(0), reset: NOW + 1500 });
    expect((await POST(makeRequest({ mode: 'sql', question: 'x' }))).headers.get('Retry-After')).toBe('2');
    mocks.visitorLimit.mockResolvedValue({ ...blocked(0), reset: NOW - 5000 });
    expect((await POST(makeRequest({ mode: 'sql', question: 'x' }))).headers.get('Retry-After')).toBe('1');
  });

  it('answers a repeat call from a cached block with 429 and no AI call', async () => {
    mocks.visitorLimit.mockResolvedValue(blocked(60, 'cacheBlock'));
    const response = await POST(makeRequest({ mode: 'sql', question: 'x' }));
    expect(response.status).toBe(429);
    expectNothingCalled();
  });
});

describe('POST /api/ai: fail closed', () => {
  const unavailableMessage = /temporarily unavailable/;

  it('returns 503 when the visitor limiter throws', async () => {
    mocks.visitorLimit.mockRejectedValue(new Error('connection refused'));
    const response = await POST(makeRequest({ mode: 'sql', question: 'x' }));
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatch(unavailableMessage);
    expectNothingCalled();
  });

  it('returns 503 when the site limiter throws', async () => {
    mocks.siteLimit.mockRejectedValue(new Error('connection refused'));
    expect((await POST(makeRequest({ mode: 'sql', question: 'x' }))).status).toBe(503);
    expectNothingCalled();
  });

  it('returns 503 when the visitor limiter reports success: true with reason "timeout"', async () => {
    mocks.visitorLimit.mockResolvedValue(timedOut());
    expect((await POST(makeRequest({ mode: 'sql', question: 'x' }))).status).toBe(503);
    expect(mocks.siteLimit).not.toHaveBeenCalled();
    expectNothingCalled();
  });

  it('returns 503 when the site limiter reports success: true with reason "timeout"', async () => {
    mocks.siteLimit.mockResolvedValue(timedOut());
    expect((await POST(makeRequest({ mode: 'sql', question: 'x' }))).status).toBe(503);
    expectNothingCalled();
  });

  it('returns 503 when the limiter returns an unexpected shape', async () => {
    mocks.visitorLimit.mockResolvedValue({});
    expect((await POST(makeRequest({ mode: 'sql', question: 'x' }))).status).toBe(503);
    expectNothingCalled();
  });

  it('returns 503 when KV_REST_API_URL is missing', async () => {
    vi.stubEnv('KV_REST_API_URL', '');
    expect((await POST(makeRequest({ mode: 'sql', question: 'x' }))).status).toBe(503);
    expectNothingCalled();
  });

  it('returns 503 when KV_REST_API_TOKEN is missing, without an unsalted fallback', async () => {
    vi.stubEnv('KV_REST_API_TOKEN', '');
    expect((await POST(makeRequest({ mode: 'sql', question: 'x' }))).status).toBe(503);
    expect(mocks.visitorLimit).not.toHaveBeenCalled();
    expectNothingCalled();
  });

  it('does not log the IP, the question, or env values', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.visitorLimit.mockRejectedValue(
      new Error(`failed for ${VISITOR_IP} with ${FAKE_TOKEN} and secret question`),
    );
    await POST(makeRequest({ mode: 'sql', question: 'secret question' }));
    const logged = JSON.stringify(errorSpy.mock.calls);
    expect(errorSpy).toHaveBeenCalled();
    for (const forbidden of [VISITOR_IP, FAKE_TOKEN, 'secret question', 'fake-redis.invalid']) {
      expect(logged).not.toContain(forbidden);
    }
  });
});

describe('POST /api/ai: generated SQL', () => {
  it.each([
    'DROP TABLE fact_interactions',
    'SELECT 1; DELETE FROM fact_interactions',
    'WITH a AS (SELECT 1) DELETE FROM fact_interactions',
    '',
  ])('returns 422 and not the SQL for %j', async generated => {
    mocks.createMessage.mockResolvedValue({ content: [{ type: 'text', text: generated }] });
    const response = await POST(makeRequest({ mode: 'sql', question: 'x' }));
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.sql).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('DELETE');
  });

  it('accepts a fenced SELECT with a trailing semicolon', async () => {
    mocks.createMessage.mockResolvedValue({ content: [{ type: 'text', text: '```sql\nSELECT 1;\n```' }] });
    const response = await POST(makeRequest({ mode: 'sql', question: 'x' }));
    expect(await response.json()).toEqual({ sql: 'SELECT 1;' });
  });
});

// ── Model settings, answer reading and AI failures ────────────────────────────
// Only narrative requests may carry results.
const bodyFor = (mode: string) => (mode === 'narrative' ? { mode, question: 'x', results: [] } : { mode, question: 'x' });
const thinkingBlock = { type: 'thinking', thinking: '', signature: 'sig' };

describe('POST /api/ai: model requests', () => {
  it.each([
    ['sql', { maxTokens: 4096, thinking: { type: 'adaptive' }, effort: 'medium' }],
    ['narrative', { maxTokens: 1024, thinking: { type: 'between_tools' }, effort: 'low' }],
    ['suggestions', { maxTokens: 512, thinking: { type: 'between_tools' }, effort: 'low' }],
  ])('sends the %s settings and no sampling parameters', async (mode, expected) => {
    await POST(makeRequest(bodyFor(mode)));
    const request = mocks.createMessage.mock.calls[0][0];
    expect(request).toMatchObject({
      model: 'claude-sonnet-5-5',
      max_tokens: expected.maxTokens,
      thinking: expected.thinking,
      output_config: { effort: expected.effort },
    });
    for (const key of ['temperature', 'top_p', 'top_k']) expect(request).not.toHaveProperty(key);
  });
});

describe('POST /api/ai: suggestions prompt', () => {
  it('sends the self-contained follow-up rules', async () => {
    await POST(makeRequest(bodyFor('suggestions')));
    const { system } = mocks.createMessage.mock.calls[0][0];
    expect(system).toContain('must make sense alone');
    expect(system).toContain('Do not ask about time of day, individual customers, or any date after 2025');
    expect(system).toContain('Net Promoter Score');
  });
});

describe('POST /api/ai: reading the answer', () => {
  it.each([
    ['sql', 'SELECT 1', { sql: 'SELECT 1' }],
    ['narrative', 'Looks fine.', { narrative: 'Looks fine.' }],
    ['suggestions', '["a","b","c"]', { suggestions: ['a', 'b', 'c'] }],
  ])('reads the %s text after a thinking block', async (mode, text, expected) => {
    mocks.createMessage.mockResolvedValue({ stop_reason: 'end_turn', content: [thinkingBlock, { type: 'text', text }] });
    const response = await POST(makeRequest(bodyFor(mode)));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expected);
  });

  it.each(['sql', 'narrative', 'suggestions'])('returns a friendly error for %s when there is no text', async mode => {
    mocks.createMessage.mockResolvedValue({ stop_reason: 'end_turn', content: [thinkingBlock] });
    const response = await POST(makeRequest(bodyFor(mode)));
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatch(/didn't return an answer/);
  });

  it('never returns or checks cut-off SQL', async () => {
    mocks.createMessage.mockResolvedValue({
      stop_reason: 'max_tokens',
      content: [{ type: 'text', text: 'SELECT * FROM fact_interactions' }],
    });
    const response = await POST(makeRequest({ mode: 'sql', question: 'x' }));
    const body = await response.json();
    expect(response.status).toBe(502);
    expect(body.sql).toBeUndefined();
    expect(body.error).toMatch(/ran out of room/);
    expect(JSON.stringify(body)).not.toContain('fact_interactions');
  });

  it('returns a friendly message for a refusal', async () => {
    mocks.createMessage.mockResolvedValue({ stop_reason: 'refusal', content: [] });
    const response = await POST(makeRequest({ mode: 'sql', question: 'x' }));
    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatch(/can't help with that question/);
  });
});

class FakeSdkError extends Error {
  constructor(
    readonly status: number | undefined,
    readonly type: string | null,
    readonly error: unknown,
    message = 'sensitive upstream text',
  ) { super(message); this.name = 'FakeSdkError'; }
}
const apiBody = (type: string) => ({ type: 'error', error: { type, message: 'sensitive upstream text' } });

describe('POST /api/ai: AI failures', () => {
  it.each([
    [404, 'not_found_error', 502, /isn't set up correctly/],
    [400, 'invalid_request_error', 502, /isn't set up correctly/],
    [401, 'authentication_error', 502, /isn't set up correctly/],
    [429, 'rate_limit_error', 503, /busy/],
    [500, 'api_error', 503, /didn't respond/],
    [529, 'overloaded_error', 503, /didn't respond/],
  ])('maps a %i %s to %i with a clear message', async (upstream, type, status, message) => {
    mocks.createMessage.mockRejectedValue(new FakeSdkError(upstream, type, apiBody(type)));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await POST(makeRequest({ mode: 'sql', question: 'secret question' }));
    expect(response.status).toBe(status);
    const body = await response.json();
    expect(body.error).toMatch(message);
    expect(body.error).not.toMatch(/Internal server error|sensitive/);
    expect(spy).toHaveBeenCalledWith('AI request failed', { mode: 'sql', errorType: type, status: upstream });
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/secret question|sensitive/);
  });

  it('handles a timeout, which has no status and a null type', async () => {
    // A one-letter class name copies what minifying does.
    mocks.createMessage.mockRejectedValue(new (class t extends FakeSdkError {})(undefined, null, undefined));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await POST(makeRequest({ mode: 'narrative', question: 'x', results: [] }));
    expect(response.status).toBe(503);
    expect(spy).toHaveBeenCalledWith('AI request failed', {
      mode: 'narrative', errorType: 'connection_error', status: undefined,
    });
  });

  it('handles an unexpected error without saying Internal server error', async () => {
    mocks.createMessage.mockRejectedValue(new Error('sensitive upstream text'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await POST(makeRequest({ mode: 'suggestions', question: 'x' }));
    expect(response.status).toBe(500);
    expect((await response.json()).error).toMatch(/Something went wrong/);
    expect(spy).toHaveBeenCalledWith('AI request failed', { mode: 'suggestions', errorType: 'unexpected_error', status: undefined });
  });

  it('returns the "didn\'t return an answer" message for a blank narrative, not an empty 200', async () => {
    mocks.createMessage.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: '   \n ' }] });
    const response = await POST(makeRequest({ mode: 'narrative', question: 'x', results: [{ a: 1 }] }));
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatch(/didn't return an answer/);
  });

  it('keeps the SQL check: unsafe SQL after a thinking block is still a 422', async () => {
    mocks.createMessage.mockResolvedValue({
      stop_reason: 'end_turn', content: [thinkingBlock, { type: 'text', text: 'DROP TABLE fact_interactions' }],
    });
    expect((await POST(makeRequest({ mode: 'sql', question: 'x' }))).status).toBe(422);
  });
});
