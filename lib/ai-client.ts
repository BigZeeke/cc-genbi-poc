// Browser-safe helper for calling /api/ai. Turns blocked and failed responses into
// Errors with a friendly message, so the page can show them in its error banner.

function describeWait(retryAfterHeader: string | null): string {
  const seconds = Number(retryAfterHeader);
  if (retryAfterHeader === null || !Number.isFinite(seconds) || seconds <= 0) return '';
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return ` Try again in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
  const hours = Math.ceil(minutes / 60);
  return ` Try again in about ${hours} ${hours === 1 ? 'hour' : 'hours'}.`;
}

export async function requestAi<T>(payload: Record<string, unknown>): Promise<T> {
  const response = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Not JSON (for example a gateway error page); handled below.
  }

  if (!response.ok) {
    const message = typeof data === 'object' && data !== null && 'error' in data
      && typeof data.error === 'string' ? data.error : 'The AI request failed.';
    const wait = response.status === 429 ? describeWait(response.headers.get('Retry-After')) : '';
    throw new Error(message + wait);
  }
  return data as T;
}
