import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestAi } from './ai-client';

const fetchMock = vi.fn();

function jsonResponse(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

async function messageFor(response: Response): Promise<string> {
  fetchMock.mockResolvedValue(response);
  try {
    await requestAi({ mode: 'sql', question: 'x' });
  } catch (error) {
    return error instanceof Error ? error.message : 'not an Error';
  }
  return 'did not throw';
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('requestAi', () => {
  it('returns the parsed body on success', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ sql: 'SELECT 1' }, 200));
    await expect(requestAi({ mode: 'sql', question: 'x' })).resolves.toEqual({ sql: 'SELECT 1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('says "1 minute" for a wait of up to one minute', async () => {
    const message = await messageFor(jsonResponse({ error: 'Slow down.' }, 429, { 'Retry-After': '45' }));
    expect(message).toBe('Slow down. Try again in about 1 minute.');
  });

  it('rounds several minutes up', async () => {
    const message = await messageFor(jsonResponse({ error: 'Slow down.' }, 429, { 'Retry-After': '1081' }));
    expect(message).toBe('Slow down. Try again in about 19 minutes.');
  });

  it('says "1 hour" for exactly 60 minutes', async () => {
    const message = await messageFor(jsonResponse({ error: 'Slow down.' }, 429, { 'Retry-After': '3600' }));
    expect(message).toBe('Slow down. Try again in about 1 hour.');
  });

  it('keeps 59 minutes in minutes', async () => {
    const message = await messageFor(jsonResponse({ error: 'Slow down.' }, 429, { 'Retry-After': '3540' }));
    expect(message).toBe('Slow down. Try again in about 59 minutes.');
  });

  it('rounds several hours up to whole hours', async () => {
    const message = await messageFor(jsonResponse({ error: 'Daily limit.' }, 429, { 'Retry-After': '37000' }));
    expect(message).toBe('Daily limit. Try again in about 11 hours.');
  });

  it('rounds just over an hour up to 2 hours', async () => {
    const message = await messageFor(jsonResponse({ error: 'x' }, 429, { 'Retry-After': '3601' }));
    expect(message).toBe('x Try again in about 2 hours.');
  });

  it('adds no wait text when Retry-After is missing', async () => {
    const message = await messageFor(jsonResponse({ error: 'Slow down.' }, 429));
    expect(message).toBe('Slow down.');
  });

  it('shows the 503 message without a wait', async () => {
    const message = await messageFor(jsonResponse({ error: 'Temporarily unavailable.' }, 503, { 'Retry-After': '60' }));
    expect(message).toBe('Temporarily unavailable.');
  });

  it('falls back to a generic message when the error response is not JSON', async () => {
    const message = await messageFor(new Response('<html>Bad gateway</html>', { status: 502 }));
    expect(message).toBe('The AI request failed.');
  });
});
