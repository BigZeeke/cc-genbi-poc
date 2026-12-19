import { createHmac } from 'node:crypto';

export type VisitorKey = { ok: true; key: string } | { ok: false };

// Keep the first 4 of 8 IPv6 groups (the /64), since one network has 2^64 addresses.
function normalizeIpv6(address: string): string {
  const withoutZone = address.split('%')[0];
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(withoutZone);
  if (mapped) return mapped[1];

  const [head, tail] = withoutZone.split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const missing = withoutZone.includes('::') ? 8 - headGroups.length - tailGroups.length : 0;
  const groups = [...headGroups, ...Array<string>(Math.max(missing, 0)).fill('0'), ...tailGroups];
  return groups.slice(0, 4).map(group => group.padStart(4, '0')).join(':') + '::/64';
}

// Only Vercel's edge sets x-vercel-forwarded-for and drops client-supplied values.
// Anywhere else (local server, "development" from `vercel env pull`) a caller could
// send any value and dodge the limit, so everyone shares one bucket there.
// Needs "Enable access to System Environment Variables" so VERCEL_ENV is set.
function isTrustedVercelEnvironment(): boolean {
  const environment = process.env.VERCEL_ENV;
  return environment === 'production' || environment === 'preview';
}

export function getClientAddress(headers: Headers): string {
  if (!isTrustedVercelEnvironment()) return 'unknown';
  const first = headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim().toLowerCase();
  if (!first) return 'unknown';
  return first.includes(':') ? normalizeIpv6(first) : first;
}

export function getVisitorKey(headers: Headers): VisitorKey {
  const secret = process.env.KV_REST_API_TOKEN;
  if (!secret) return { ok: false };
  const key = createHmac('sha256', secret).update(getClientAddress(headers)).digest('hex');
  return { ok: true, key };
}
