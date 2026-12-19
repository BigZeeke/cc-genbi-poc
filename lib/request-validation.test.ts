import { describe, expect, it } from 'vitest';
import { parseAiRequest } from './request-validation';
import { MAX_BODY_BYTES, MAX_QUESTION_LENGTH, MAX_RESULT_ROWS, MAX_RESULTS_BYTES } from './ai-limits';
import { utf8ByteLength } from './utf8-bytes';

function makeRequest(body: unknown): Request {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request('http://localhost/api/ai', { method: 'POST', body: text });
}

describe('parseAiRequest', () => {
  it('accepts a normal sql request', async () => {
    const parsed = await parseAiRequest(makeRequest({ mode: 'sql', question: ' How many calls? ' }));
    expect(parsed).toEqual({ ok: true, body: { mode: 'sql', question: 'How many calls?', results: [] } });
  });

  it('accepts a question of exactly the maximum length', async () => {
    const question = 'a'.repeat(MAX_QUESTION_LENGTH);
    expect((await parseAiRequest(makeRequest({ mode: 'sql', question }))).ok).toBe(true);
  });

  it('rejects a question one character too long', async () => {
    const question = 'a'.repeat(MAX_QUESTION_LENGTH + 1);
    expect((await parseAiRequest(makeRequest({ mode: 'sql', question }))).ok).toBe(false);
  });

  it('rejects empty and whitespace questions and non-string questions', async () => {
    for (const question of ['', '   ', 5, null]) {
      expect((await parseAiRequest(makeRequest({ mode: 'sql', question }))).ok).toBe(false);
    }
  });

  it('rejects bad JSON, non-object JSON, and bad modes', async () => {
    expect((await parseAiRequest(makeRequest('{not json'))).ok).toBe(false);
    expect((await parseAiRequest(makeRequest('[1]'))).ok).toBe(false);
    expect((await parseAiRequest(makeRequest({ mode: 'drop', question: 'x' }))).ok).toBe(false);
    expect((await parseAiRequest(makeRequest({ question: 'x' }))).ok).toBe(false);
  });

  it('rejects results outside narrative mode', async () => {
    for (const mode of ['sql', 'suggestions']) {
      expect((await parseAiRequest(makeRequest({ mode, question: 'x', results: [] }))).ok).toBe(false);
    }
  });

  it('accepts exactly the maximum number of rows and rejects one more', async () => {
    const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ index }));
    const atLimit = await parseAiRequest(makeRequest({ mode: 'narrative', question: 'x', results: rows(MAX_RESULT_ROWS) }));
    const overLimit = await parseAiRequest(makeRequest({ mode: 'narrative', question: 'x', results: rows(MAX_RESULT_ROWS + 1) }));
    expect(atLimit.ok).toBe(true);
    expect(overLimit.ok).toBe(false);
  });

  it('measures results in bytes at exactly the cap', async () => {
    const overhead = utf8ByteLength(JSON.stringify([{ note: '' }]));
    const exact = [{ note: 'a'.repeat(MAX_RESULTS_BYTES - overhead) }];
    expect(utf8ByteLength(JSON.stringify(exact))).toBe(MAX_RESULTS_BYTES);
    expect((await parseAiRequest(makeRequest({ mode: 'narrative', question: 'x', results: exact }))).ok).toBe(true);
    const over = [{ note: 'a'.repeat(MAX_RESULTS_BYTES - overhead + 1) }];
    expect((await parseAiRequest(makeRequest({ mode: 'narrative', question: 'x', results: over }))).ok).toBe(false);
  });

  it('rejects multi-byte results whose string length is under the cap', async () => {
    const results = [{ note: '€'.repeat(6000) }];
    expect(JSON.stringify(results).length).toBeLessThan(MAX_RESULTS_BYTES);
    expect((await parseAiRequest(makeRequest({ mode: 'narrative', question: 'x', results }))).ok).toBe(false);
  });

  it('rejects results that are not plain objects', async () => {
    for (const results of [['a'], [[1]], [null], 'text', {}]) {
      expect((await parseAiRequest(makeRequest({ mode: 'narrative', question: 'x', results }))).ok).toBe(false);
    }
  });

  it('rejects a body over the byte cap before parsing it', async () => {
    const oversized = ' '.repeat(MAX_BODY_BYTES + 1);
    expect((await parseAiRequest(makeRequest(oversized))).ok).toBe(false);
  });

  it('rejects an oversized multi-byte body even if its string length is under the cap', async () => {
    const text = JSON.stringify({ mode: 'sql', question: 'x', padding: '€'.repeat(7000) });
    expect(text.length).toBeLessThan(MAX_BODY_BYTES);
    expect((await parseAiRequest(makeRequest(text))).ok).toBe(false);
  });
});
