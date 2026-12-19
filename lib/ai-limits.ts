// Browser-safe: app/page.tsx imports this file, so no Node-only modules here.

export const VISITOR_LIMIT = { calls: 30, window: '1 h' } as const;
export const SITE_LIMIT = { calls: 300, window: '1 d' } as const;

export const MAX_QUESTION_LENGTH = 500;
export const MAX_RESULT_ROWS = 20;
export const MAX_RESULTS_BYTES = 15_000;
export const MAX_BODY_BYTES = 20_000;

export const REDIS_TIMEOUT_MS = 2000;
