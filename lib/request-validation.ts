import { MAX_BODY_BYTES, MAX_QUESTION_LENGTH, MAX_RESULT_ROWS, MAX_RESULTS_BYTES } from './ai-limits';
import { utf8ByteLength } from './utf8-bytes';
import type { ResultRow } from './fit-rows';

export type AiMode = 'sql' | 'narrative' | 'suggestions';

export type AiRequest = {
  mode: AiMode;
  question: string;
  results: ResultRow[];
};

export type ParsedAiRequest =
  | { ok: true; body: AiRequest }
  | { ok: false; status: 400; error: string };

const AI_MODES: readonly string[] = ['sql', 'narrative', 'suggestions'];

function reject(error: string): ParsedAiRequest {
  return { ok: false, status: 400, error };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateResults(results: unknown): results is ResultRow[] {
  if (!Array.isArray(results) || results.length > MAX_RESULT_ROWS) return false;
  if (!results.every(isPlainObject)) return false;
  return utf8ByteLength(JSON.stringify(results)) <= MAX_RESULTS_BYTES;
}

export async function parseAiRequest(request: Request): Promise<ParsedAiRequest> {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return reject('Request is too large.');
  }

  let text: string;
  try {
    text = await request.text();
  } catch {
    return reject('Invalid request.');
  }
  if (utf8ByteLength(text) > MAX_BODY_BYTES) return reject('Request is too large.');

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return reject('Request body must be valid JSON.');
  }
  if (!isPlainObject(parsed)) return reject('Invalid request.');

  const { mode, question, results } = parsed;
  if (typeof mode !== 'string' || !AI_MODES.includes(mode)) return reject('Unknown mode.');

  if (typeof question !== 'string') return reject('A question is required.');
  const trimmedQuestion = question.trim();
  if (trimmedQuestion.length === 0) return reject('A question is required.');
  if (trimmedQuestion.length > MAX_QUESTION_LENGTH) {
    return reject(`Questions can be at most ${MAX_QUESTION_LENGTH} characters.`);
  }

  if (mode !== 'narrative') {
    if (results !== undefined) return reject('Results are only accepted for narratives.');
    return { ok: true, body: { mode: mode as AiMode, question: trimmedQuestion, results: [] } };
  }

  if (results === undefined) {
    return { ok: true, body: { mode: 'narrative', question: trimmedQuestion, results: [] } };
  }
  if (!validateResults(results)) return reject('Results are too large or malformed.');
  return { ok: true, body: { mode: 'narrative', question: trimmedQuestion, results } };
}
