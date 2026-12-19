import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClientAddress, getVisitorKey } from './client-identity';

function headersWith(values: Record<string, string>): Headers {
  return new Headers(values);
}

afterEach(() => { vi.unstubAllEnvs(); });

describe('getClientAddress', () => {
  describe.each(['production', 'preview'])('in Vercel %s', environment => {
    beforeEach(() => { vi.stubEnv('VERCEL_ENV', environment); });

    it('trusts x-vercel-forwarded-for', () => {
      expect(getClientAddress(headersWith({ 'x-vercel-forwarded-for': '1.1.1.1' }))).toBe('1.1.1.1');
    });

    it('uses the first entry of a list', () => {
      expect(getClientAddress(headersWith({ 'x-vercel-forwarded-for': '1.1.1.1, 9.9.9.9' }))).toBe('1.1.1.1');
    });

    it('ignores x-forwarded-for, alone or alongside the Vercel header', () => {
      expect(getClientAddress(headersWith({ 'x-forwarded-for': '2.2.2.2' }))).toBe('unknown');
      const both = headersWith({ 'x-vercel-forwarded-for': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' });
      expect(getClientAddress(both)).toBe('1.1.1.1');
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

  describe('outside Vercel production and preview', () => {
    const spoofedHeaders = { 'x-vercel-forwarded-for': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' };

    it('uses the shared bucket in development, even with both headers set', () => {
      vi.stubEnv('VERCEL_ENV', 'development');
      expect(getClientAddress(headersWith(spoofedHeaders))).toBe('unknown');
    });

    it('uses the shared bucket when VERCEL_ENV is missing', () => {
      vi.stubEnv('VERCEL_ENV', '');
      expect(getClientAddress(headersWith(spoofedHeaders))).toBe('unknown');
    });

    it('uses the shared bucket for an unexpected VERCEL_ENV value', () => {
      vi.stubEnv('VERCEL_ENV', 'staging');
      expect(getClientAddress(headersWith(spoofedHeaders))).toBe('unknown');
    });

    it('gives rotating header values the same visitor key', () => {
      vi.stubEnv('VERCEL_ENV', 'development');
      vi.stubEnv('KV_REST_API_TOKEN', 'test-token');
      const first = getVisitorKey(headersWith({ 'x-vercel-forwarded-for': '1.1.1.1' }));
      const second = getVisitorKey(headersWith({ 'x-vercel-forwarded-for': '1.1.1.2' }));
      expect(first).toEqual(second);
    });
  });
});

describe('getVisitorKey', () => {
  beforeEach(() => {
    vi.stubEnv('KV_REST_API_TOKEN', 'test-token');
    vi.stubEnv('VERCEL_ENV', 'preview');
  });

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
