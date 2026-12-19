import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClientAddress, getVisitorKey } from './client-identity';

function headersWith(values: Record<string, string>): Headers {
  return new Headers(values);
}

describe('getClientAddress', () => {
  it('prefers x-vercel-forwarded-for over x-forwarded-for', () => {
    const headers = headersWith({ 'x-vercel-forwarded-for': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' });
    expect(getClientAddress(headers)).toBe('1.1.1.1');
  });

  it('falls back to the first x-forwarded-for entry', () => {
    expect(getClientAddress(headersWith({ 'x-forwarded-for': '2.2.2.2, 3.3.3.3' }))).toBe('2.2.2.2');
  });

  it('uses a shared bucket when no header is present', () => {
    expect(getClientAddress(headersWith({}))).toBe('unknown');
  });

  it('groups IPv6 addresses by their /64', () => {
    const first = getClientAddress(headersWith({ 'x-vercel-forwarded-for': '2001:db8:1:2:aaaa:bbbb:cccc:dddd' }));
    const second = getClientAddress(headersWith({ 'x-vercel-forwarded-for': '2001:db8:1:2::1' }));
    const other = getClientAddress(headersWith({ 'x-vercel-forwarded-for': '2001:db8:1:3::1' }));
    expect(first).toBe(second);
    expect(first).not.toBe(other);
  });

  it('treats an IPv4-mapped IPv6 address as IPv4', () => {
    expect(getClientAddress(headersWith({ 'x-vercel-forwarded-for': '::ffff:1.2.3.4' }))).toBe('1.2.3.4');
  });
});

describe('getVisitorKey', () => {
  beforeEach(() => { vi.stubEnv('KV_REST_API_TOKEN', 'test-token'); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('returns the HMAC of the address, not the address', () => {
    const result = getVisitorKey(headersWith({ 'x-vercel-forwarded-for': '1.2.3.4' }));
    const expected = createHmac('sha256', 'test-token').update('1.2.3.4').digest('hex');
    expect(result).toEqual({ ok: true, key: expected });
    expect(JSON.stringify(result)).not.toContain('1.2.3.4');
  });

  it('is stable for one address and different for different addresses', () => {
    const one = getVisitorKey(headersWith({ 'x-vercel-forwarded-for': '1.1.1.1' }));
    const again = getVisitorKey(headersWith({ 'x-vercel-forwarded-for': '1.1.1.1' }));
    const other = getVisitorKey(headersWith({ 'x-vercel-forwarded-for': '1.1.1.2' }));
    expect(one).toEqual(again);
    expect(one).not.toEqual(other);
  });

  it('changes when the token changes', () => {
    const before = getVisitorKey(headersWith({ 'x-vercel-forwarded-for': '1.1.1.1' }));
    vi.stubEnv('KV_REST_API_TOKEN', 'other-token');
    expect(getVisitorKey(headersWith({ 'x-vercel-forwarded-for': '1.1.1.1' }))).not.toEqual(before);
  });

  it('returns an error, never a hash, when the token is missing', () => {
    vi.stubEnv('KV_REST_API_TOKEN', '');
    expect(getVisitorKey(headersWith({ 'x-vercel-forwarded-for': '1.1.1.1' }))).toEqual({ ok: false });
  });
});
