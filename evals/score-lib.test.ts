import { describe, expect, it } from 'vitest';
import { compareAgainstAny, compareResults, numbersMatch } from './score-lib.mjs';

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

describe('precision is set per column', () => {
  // SQLite drops trailing zeros: 0.150 arrives as 0.15. Comparing that value alone
  // at two decimals would pair it with 0.146.
  const expected = result([['Async', 0.146], ['Inbound', 0.15], ['Outbound', 0.143]]);

  it('keeps 0.15 and 0.146 apart in the same column, in any row order', () => {
    const rows = [['Async', 0.146], ['Inbound', 0.15], ['Outbound', 0.143]];
    for (const order of [[0, 1, 2], [1, 0, 2], [2, 1, 0], [1, 2, 0]]) {
      expect(compare(expected, result(order.map(index => rows[index]))).pass).toBe(true);
    }
  });
  it('fails when 0.15 stands where 0.146 should be', () => {
    const wrong = result([['Async', 0.15], ['Inbound', 0.146], ['Outbound', 0.143]]);
    expect(compare(expected, wrong).pass).toBe(false);
  });
  it('fails a value that is only close when both columns have three decimals', () => {
    expect(compare(result([[0.146], [0.15]]), result([[0.147], [0.15]])).pass).toBe(false);
  });
  it('compares at the lower precision when the generated column is rounded harder', () => {
    expect(compare(result([[0.146], [0.153]]), result([[0.15], [0.15]])).pass).toBe(true);
  });
  it('still matches 77.9 and 77.87, and not 77.8, inside a column', () => {
    expect(compare(result([['a', 77.9], ['b', 80]]), result([['a', 77.87], ['b', 80.0]])).pass).toBe(true);
    expect(compare(result([['a', 77.9], ['b', 80]]), result([['a', 77.8], ['b', 80]])).pass).toBe(false);
  });
  it('compares two columns of whole numbers exactly', () => {
    expect(compare(result([[7461], [7330]]), result([[7461], [7330]])).pass).toBe(true);
    expect(compare(result([[7461]]), result([[7462]])).pass).toBe(false);
  });
});

describe('period labels', () => {
  const values = [416.9, 411.8, 416.7];
  const byNumber = result(values.map((aht, index) => [index + 1, aht]));
  const byName = result(values.map((aht, index) => [['January', 'February', 'March'][index], aht]));
  const byYearMonth = result(values.map((aht, index) => [`2025-0${index + 1}`, aht]));
  const accepted = [byNumber, byName, byYearMonth];
  const options = { ordered: true, ahtUnit: 1 };
  const compareAny = (generated: Result) => compareAgainstAny(accepted, generated, options) as { pass: boolean; reason: string };

  it('accepts a month as a number, a name or YYYY-MM', () => {
    for (const version of accepted) expect(compareAny(version).pass).toBe(true);
  });
  it('accepts extra columns, such as the number and the name together', () => {
    expect(compareAny(result(values.map((aht, index) => [index + 1, ['January', 'February', 'March'][index], aht]))).pass).toBe(true);
  });
  it('fails right values with the wrong months', () => {
    expect(compareAny(result(values.map((aht, index) => [index + 4, aht]))).pass).toBe(false);
    expect(compareAny(result(values.map((aht, index) => [`2024-0${index + 1}`, aht]))).pass).toBe(false);
  });
  it('fails right months with the values on the wrong months', () => {
    expect(compareAny(result([[1, 411.8], [2, 416.9], [3, 416.7]])).pass).toBe(false);
  });
  it('keeps month order', () => {
    expect(compareAny(result([[3, 416.7], [2, 411.8], [1, 416.9]])).pass).toBe(false);
  });

  const sentiment = [['Async', 0.146], ['Inbound', 0.15], ['Async', 0.153], ['Inbound', 0.141]];
  const quarters = [[2024, 1], [2024, 1], [2024, 2], [2024, 2]];
  const asColumns = result(sentiment.map(([type, value], index) => [...quarters[index], type, value]));
  const label = (format: (year: number, quarter: number) => string) =>
    result(sentiment.map(([type, value], index) => [format(quarters[index][0], quarters[index][1]), type, value]));
  const quarterly = [
    asColumns,
    label((year, quarter) => `${year}-Q${quarter}`),
    label((year, quarter) => `${year} Q${quarter}`),
    label((year, quarter) => `Q${quarter} ${year}`),
  ];
  const compareQuarter = (generated: Result) => compareAgainstAny(quarterly, generated) as { pass: boolean; reason: string };

  it('accepts year and quarter columns, or 2024-Q1, 2024 Q1, Q1 2024', () => {
    for (const version of quarterly) expect(compareQuarter(version).pass).toBe(true);
  });
  it('fails right sentiment values with the wrong quarters', () => {
    const wrongQuarters = [[2024, 3], [2024, 3], [2024, 4], [2024, 4]];
    expect(compareQuarter(result(sentiment.map(([type, value], index) => [...wrongQuarters[index], type, value]))).pass).toBe(false);
    expect(compareQuarter(label((year, quarter) => `${year}-Q${quarter + 2}`)).pass).toBe(false);
  });
  it('fails right values when the quarters are swapped between rows', () => {
    const swapped = result(sentiment.map(([type, value], index) => [...quarters[(index + 2) % 4], type, value]));
    expect(compareQuarter(swapped).pass).toBe(false);
  });
});
