import { describe, expect, it } from 'vitest';
import { fitRowsToByteLimit } from './fit-rows';
import { MAX_RESULT_ROWS, MAX_RESULTS_BYTES } from './ai-limits';
import { validateResults } from './request-validation';
import { utf8ByteLength } from './utf8-bytes';

describe('fitRowsToByteLimit', () => {
  it('leaves small results unchanged', () => {
    const rows = [{ region: 'East', nps: 10 }, { region: 'West', nps: 20 }];
    expect(fitRowsToByteLimit(rows, MAX_RESULT_ROWS, MAX_RESULTS_BYTES)).toEqual(rows);
  });

  it('keeps at most the row limit', () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({ index }));
    expect(fitRowsToByteLimit(rows, 20, MAX_RESULTS_BYTES)).toHaveLength(20);
  });

  it('drops rows from the end and keeps the first rows in order', () => {
    const rows = Array.from({ length: 20 }, (_, index) => ({ index, note: 'x'.repeat(2000) }));
    const fitted = fitRowsToByteLimit(rows, 20, MAX_RESULTS_BYTES);
    expect(fitted.length).toBeGreaterThan(0);
    expect(fitted.length).toBeLessThan(20);
    expect(fitted).toEqual(rows.slice(0, fitted.length));
    expect(utf8ByteLength(JSON.stringify(fitted))).toBeLessThanOrEqual(MAX_RESULTS_BYTES);
  });

  it('counts multi-byte characters as bytes', () => {
    const rows = [{ note: '€'.repeat(3000) }, { note: '€'.repeat(3000) }];
    const fitted = fitRowsToByteLimit(rows, 20, MAX_RESULTS_BYTES);
    expect(fitted).toHaveLength(1);
    expect(JSON.stringify(rows).length).toBeLessThan(MAX_RESULTS_BYTES * 2);
  });

  it('returns an empty list when even the first row is too large', () => {
    expect(fitRowsToByteLimit([{ note: 'x'.repeat(20_000) }], 20, MAX_RESULTS_BYTES)).toEqual([]);
  });

  it('always produces output the server accepts', () => {
    const rows = Array.from({ length: 25 }, (_, index) => ({ index, note: '€'.repeat(400) }));
    const fitted = fitRowsToByteLimit(rows, MAX_RESULT_ROWS, MAX_RESULTS_BYTES);
    expect(validateResults(fitted)).toBe(true);
  });
});
