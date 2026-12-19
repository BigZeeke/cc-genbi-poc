// Comparison rules for the accuracy check. A result is { columns: string[], rows: unknown[][] }.

export function decimalPlaces(value) {
  const text = String(value);
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

function roundTo(value, places) {
  const scale = 10 ** places;
  // toPrecision absorbs binary noise such as 77.85 * 10 = 778.4999999.
  return Math.round(Number((value * scale).toPrecision(12))) / scale;
}

// Numbers are compared at the lower precision of the two columns, so 77.9 matches
// 77.87 but not 77.8. Precision is set per column (the most decimals any value in it
// has), not per value: SQLite drops trailing zeros, so 0.150 arrives as 0.15, and
// comparing that value alone at two decimals would pair it with 0.146.
// A column of whole numbers next to a column with decimals is compared at one
// decimal, because SQLite returns 77.0 as 77.
export function columnPlaces(values) {
  return values.reduce((most, value) => (typeof value === 'number' ? Math.max(most, decimalPlaces(value)) : most), 0);
}

function placesBetween(expectedPlaces, generatedPlaces) {
  if (expectedPlaces === 0 && generatedPlaces === 0) return 0;
  if (expectedPlaces === 0 || generatedPlaces === 0) return 1;
  return Math.min(expectedPlaces, generatedPlaces);
}

export function numbersMatchAtPlaces(first, second, places) {
  return places === 0 ? first === second : roundTo(first, places) === roundTo(second, places);
}

// Two single values, each treated as its own column.
export function numbersMatch(first, second) {
  return numbersMatchAtPlaces(first, second, placesBetween(decimalPlaces(first), decimalPlaces(second)));
}

function equalNonNumbers(expected, actual) {
  if (expected === null || actual === null) return expected === actual;
  return typeof expected === 'string' && typeof actual === 'string' && expected.trim() === actual.trim();
}

// Compares cells of one expected column with cells of one generated column.
function cellMatcher(expectedValues, generatedValues) {
  const places = placesBetween(columnPlaces(expectedValues), columnPlaces(generatedValues));
  return (expected, actual) => (typeof expected === 'number' && typeof actual === 'number'
    ? numbersMatchAtPlaces(expected, actual, places)
    : equalNonNumbers(expected, actual));
}

// Expected AHT in seconds against a generated column in minutes.
function minutesMatcher(generatedValues) {
  const places = Math.max(1, columnPlaces(generatedValues));
  return (expectedSeconds, generatedMinutes) => typeof expectedSeconds === 'number'
    && typeof generatedMinutes === 'number'
    && roundTo(expectedSeconds / 60, places) === roundTo(generatedMinutes, places);
}

export function minutesMatch(expectedSeconds, generatedMinutes) {
  return minutesMatcher([generatedMinutes])(expectedSeconds, generatedMinutes);
}

export function cellsMatch(expected, actual) {
  return cellMatcher([expected], [actual])(expected, actual);
}

// Both lists hold the same values, in any order.
function sameValues(expectedValues, actualValues, match) {
  const unused = [...actualValues];
  for (const expected of expectedValues) {
    const found = unused.findIndex(actual => match(expected, actual));
    if (found === -1) return false;
    unused.splice(found, 1);
  }
  return true;
}

function column(rows, index) {
  return rows.map(row => row[index]);
}

function rowsMatch(expectedRows, actualRows, mapping, ordered) {
  const same = (expectedRow, actualRow) =>
    mapping.every(({ expectedIndex, generatedIndex, match }) =>
      match(expectedRow[expectedIndex], actualRow[generatedIndex]));
  if (ordered) return expectedRows.every((row, index) => same(row, actualRows[index]));
  const unused = [...actualRows];
  for (const expectedRow of expectedRows) {
    const found = unused.findIndex(actualRow => same(expectedRow, actualRow));
    if (found === -1) return false;
    unused.splice(found, 1);
  }
  return true;
}

// Each expected column must map to a different generated column that agrees on
// every row. Extra generated columns are fine.
function findMapping(expectedRows, actualRows, options, ordered) {
  const expectedCount = expectedRows[0].length;
  const candidatesByColumn = [];
  for (let expectedIndex = 0; expectedIndex < expectedCount; expectedIndex += 1) {
    const expectedValues = column(expectedRows, expectedIndex);
    const candidates = [];
    for (let generatedIndex = 0; generatedIndex < actualRows[0].length; generatedIndex += 1) {
      const generatedValues = column(actualRows, generatedIndex);
      const matchers = [cellMatcher(expectedValues, generatedValues)];
      if (options.ahtUnit === expectedIndex) matchers.push(minutesMatcher(generatedValues));
      for (const match of matchers) {
        if (sameValues(expectedValues, generatedValues, match)) {
          candidates.push({ expectedIndex, generatedIndex, match });
        }
      }
    }
    if (candidates.length === 0) return { missingColumn: expectedIndex };
    candidatesByColumn.push(candidates);
  }

  const chosen = [];
  const search = depth => {
    if (depth === candidatesByColumn.length) return rowsMatch(expectedRows, actualRows, chosen, ordered);
    for (const candidate of candidatesByColumn[depth]) {
      if (chosen.some(other => other.generatedIndex === candidate.generatedIndex)) continue;
      chosen.push(candidate);
      if (search(depth + 1)) return true;
      chosen.pop();
    }
    return false;
  };
  return search(0) ? { mapping: [...chosen] } : { rowMismatch: true };
}

export function compareResults(expected, generated, options = {}) {
  if (generated.rows.length === 0) return { pass: false, reason: 'returned no rows' };
  if (expected.rows.length === 0) return { pass: false, reason: 'the hand-written SQL returned no rows' };

  const expectedColumns = expected.rows[0].length;
  if (generated.rows[0].length < expectedColumns) {
    return { pass: false, reason: `has ${generated.rows[0].length} columns, needs at least ${expectedColumns}` };
  }

  // "Which is highest": the top row alone, or a ranked list with that row first.
  let expectedRows = expected.rows;
  let generatedRows = generated.rows;
  if (options.rank) {
    expectedRows = expected.rows.slice(0, 1);
    generatedRows = generated.rows.slice(0, 1);
  } else if (generated.rows.length !== expected.rows.length) {
    return { pass: false, reason: `returned ${generated.rows.length} rows, expected ${expected.rows.length}` };
  }

  const ordered = Boolean(options.ordered);
  const result = findMapping(expectedRows, generatedRows, options, ordered);
  if (result.mapping) return { pass: true, reason: 'matches' };
  if (result.missingColumn !== undefined) {
    const name = expected.columns?.[result.missingColumn] ?? `#${result.missingColumn + 1}`;
    return { pass: false, reason: `no generated column agrees with expected column "${name}"` };
  }
  if (ordered && findMapping(expectedRows, generatedRows, options, false).mapping) {
    return { pass: false, reason: 'right rows, wrong order' };
  }
  return { pass: false, reason: options.rank ? 'the first row is not the expected row' : 'the columns match one by one, but not row by row' };
}

// A question can list several accepted SQL versions (for example a month as a
// number, a name or YYYY-MM). It passes if any one of them matches.
export function compareAgainstAny(expectedResults, generated, options = {}) {
  let first;
  for (const expected of expectedResults) {
    const outcome = compareResults(expected, generated, options);
    if (outcome.pass) return outcome;
    first ??= outcome;
  }
  return first;
}
