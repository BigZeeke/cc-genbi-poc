import { describe, expect, it } from 'vitest';
import { compareResults, numbersMatch } from './score-lib.mjs';

type Result = { columns: string[]; rows: unknown[][] };
type Options = { ordered?: boolean; rank?: boolean; ahtUnit?: number };
const result = (rows: unknown[][], columns: string[] = rows[0].map((_, index) => `c${index}`)): Result => ({ columns, rows });
const compare = (expected: Result, generated: Result, options?: Options) =>
  compareResults(expected, generated, options) as { pass: boolean; reason: string };

describe('numbers at the lower precision', () => {
  it('matches 77.9 and 77.87', () => {
    expect(numbersMatch(77.9, 77.87)).toBe(true);
    expect(numbersMatch(77.87, 77.9)).toBe(true);
  });
  it('does not match 77.9 and 77.8', () => {
    expect(numbersMatch(77.9, 77.8)).toBe(false);
  });
  it('rounds halves up despite binary noise', () => {
    expect(numbersMatch(77.9, 77.85)).toBe(true);
  });
  it('compares a whole number with a decimal at one decimal', () => {
    expect(numbersMatch(77, 77.04)).toBe(true);
    expect(numbersMatch(77, 77.4)).toBe(false);
  });
  it('needs two whole numbers to be equal', () => {
    expect(numbersMatch(5, 5)).toBe(true);
    expect(numbersMatch(5, 6)).toBe(false);
  });
  it('applies to whole results', () => {
    expect(compare(result([['EMEA', 77.9]]), result([['EMEA', 77.87]])).pass).toBe(true);
    expect(compare(result([['EMEA', 77.9]]), result([['EMEA', 77.8]])).pass).toBe(false);
  });
});

describe('extra columns and whole-column matching', () => {
  const expected = result([['APAC', 11.1], ['EMEA', 18.1]]);

  it('accepts extra columns, in any position', () => {
    expect(compare(expected, result([[1000, 'APAC', 11.1], [2000, 'EMEA', 18.1]])).pass).toBe(true);
  });
  it('accepts rows in a different order when order does not matter', () => {
    expect(compare(expected, result([['EMEA', 18.1], ['APAC', 11.1]])).pass).toBe(true);
  });
  it('fails when an expected column is missing', () => {
    const outcome = compare(expected, result([['APAC'], ['EMEA']]));
    expect(outcome.pass).toBe(false);
    expect(outcome.reason).toMatch(/fewer|at least/);
  });
  it('fails when the values exist but on the wrong rows', () => {
    const outcome = compare(expected, result([['APAC', 18.1], ['EMEA', 11.1]]));
    expect(outcome.pass).toBe(false);
    expect(outcome.reason).toMatch(/row by row/);
  });
  it('fails when an extra column holds the values but no column matches a label', () => {
    expect(compare(expected, result([['x', 11.1], ['y', 18.1]])).pass).toBe(false);
  });
  it('does not use one generated column for two expected columns', () => {
    const duplicate = result([[5, 5], [7, 7]]);
    expect(compare(duplicate, result([[5, 1], [7, 2]]), {}).pass).toBe(false);
    expect(compare(duplicate, result([[5, 1, 5], [7, 2, 7]]), {}).pass).toBe(true);
  });
  it('fails on a different row count and on no rows', () => {
    expect(compare(expected, result([['APAC', 11.1]])).reason).toMatch(/returned 1 rows/);
    expect(compare(expected, { columns: [], rows: [] }).reason).toMatch(/no rows/);
  });
});

describe('ordered results', () => {
  const expected = result([['BLR-01', 7461], ['ATL-01', 7330]]);
  it('passes in the right order', () => {
    expect(compare(expected, result([['BLR-01', 7461], ['ATL-01', 7330]]), { ordered: true }).pass).toBe(true);
  });
  it('fails in the wrong order, and says so', () => {
    const outcome = compare(expected, result([['ATL-01', 7330], ['BLR-01', 7461]]), { ordered: true });
    expect(outcome).toEqual({ pass: false, reason: 'right rows, wrong order' });
  });
});

describe('highest or lowest questions', () => {
  const expected = result([['EMEA', 77.9]]);
  const options = { rank: true };
  it('accepts the top row alone', () => {
    expect(compare(expected, result([['EMEA', 77.9]]), options).pass).toBe(true);
  });
  it('accepts a ranked list with the right row first', () => {
    expect(compare(expected, result([['EMEA', 77.87, 1], ['APAC', 77.1, 2], ['LATAM', 76, 3]]), options).pass).toBe(true);
  });
  it('rejects a list with the wrong row first', () => {
    expect(compare(expected, result([['APAC', 77.1], ['EMEA', 77.9]]), options).pass).toBe(false);
  });
  it('rejects a wrong single row', () => {
    expect(compare(expected, result([['EMEA', 77.5]]), options).pass).toBe(false);
  });
  it('does not accept a list for a one-row answer unless the question is marked', () => {
    expect(compare(expected, result([['EMEA', 77.9], ['APAC', 77.1]])).pass).toBe(false);
  });
});

describe('AHT in seconds or minutes', () => {
  const expected = result([[416.5]]);
  it('accepts minutes where the question does not say', () => {
    expect(compare(expected, result([[6.94]]), { ahtUnit: 0 }).pass).toBe(true);
    expect(compare(expected, result([[6.9]]), { ahtUnit: 0 }).pass).toBe(true);
    expect(compare(expected, result([[416.5]]), { ahtUnit: 0 }).pass).toBe(true);
  });
  it('rejects wrong minutes', () => {
    expect(compare(expected, result([[7.1]]), { ahtUnit: 0 }).pass).toBe(false);
  });
  it('rejects minutes where the unit is not open', () => {
    expect(compare(expected, result([[6.94]])).pass).toBe(false);
  });
  it('does not treat other columns as minutes', () => {
    const labelled = result([['Jan', 416.5]]);
    expect(compare(labelled, result([['Jan', 6.94]]), { ahtUnit: 0 }).pass).toBe(false);
  });
});
