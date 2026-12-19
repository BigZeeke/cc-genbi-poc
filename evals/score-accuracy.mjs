// Scores AI-generated SQL against the hand-written SQL in evals/questions.mjs.
//   node evals/score-accuracy.mjs generated.json     score the file the browser snippet saved
//   node evals/score-accuracy.mjs --check-expected   run only the hand-written SQL
// Makes no AI calls. The database is opened read-only.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { QUESTIONS } from './questions.mjs';
import { cellsMatch, compareAgainstAny } from './score-lib.mjs';

const databasePath = fileURLToPath(new URL('../public/cc_mart.db', import.meta.url));

// A read-only connection plus prepare(), which accepts one statement and tells us
// whether it reads, stand in for the app's SELECT-only check (that is TypeScript).
function runQuery(database, sql) {
  const statement = database.prepare(sql);
  if (!statement.reader) throw new Error('not a SELECT');
  return { columns: statement.columns().map(column => column.name), rows: statement.raw().all() };
}

function preview(result) {
  const shown = result.rows.slice(0, 4).map(row => JSON.stringify(row)).join('  ');
  return `${result.rows.length} rows: ${shown}${result.rows.length > 4 ? ' ...' : ''}`;
}

function expectedVersions(question) {
  return [question.expectedSql, ...(question.alternativeSql ?? [])];
}

function checkExpected(database) {
  let problems = 0;
  for (const question of QUESTIONS) {
    const result = runQuery(database, question.expectedSql);
    const issues = [];
    if (result.rows.length === 0) issues.push('returned no rows');
    for (const [index, sql] of (question.alternativeSql ?? []).entries()) {
      const other = runQuery(database, sql);
      if (other.rows.length !== result.rows.length) issues.push(`alternative ${index + 1} returned ${other.rows.length} rows, not ${result.rows.length}`);
    }
    if (question.knownAnswer) {
      const known = { columns: [], rows: question.knownAnswer };
      const agrees = result.rows.length === known.rows.length
        && known.rows.every((row, index) => row.every((cell, cellIndex) => cellsMatch(cell, result.rows[index]?.[cellIndex])));
      if (!agrees) issues.push(`differs from the known answer ${JSON.stringify(known.rows)}`);
    }
    problems += issues.length;
    const versions = question.alternativeSql ? ` (${expectedVersions(question).length} versions)` : '';
    console.log(`${issues.length ? 'PROBLEM' : 'ok     '} ${question.id}  ${question.source.padEnd(6)} ${preview(result)}${versions}${issues.length ? `  <-- ${issues.join('; ')}` : ''}`);
  }
  console.log(`\n${QUESTIONS.length} hand-written queries ran; ${problems} problems.`);
  return problems === 0;
}

function score(database, generatedPath) {
  const generatedById = new Map(JSON.parse(readFileSync(generatedPath, 'utf8')).map(entry => [entry.id, entry]));
  const tally = { sample: { pass: 0, total: 0 }, extra: { pass: 0, total: 0 } };

  for (const question of QUESTIONS) {
    const entry = generatedById.get(question.id);
    let outcome;
    let generatedResult;
    if (!entry) {
      outcome = { label: 'MISSING', reason: 'not in the file' };
    } else if (typeof entry.sql !== 'string' || entry.sql === '') {
      outcome = { label: 'MISSING', reason: `no SQL (status ${entry.status}${entry.error ? `: ${entry.error}` : ''})` };
    } else {
      try {
        generatedResult = runQuery(database, entry.sql);
        const compared = compareAgainstAny(
          expectedVersions(question).map(sql => runQuery(database, sql)), generatedResult, question,
        );
        outcome = { label: compared.pass ? 'PASS' : 'FAIL', reason: compared.reason };
      } catch (error) {
        outcome = { label: 'ERROR', reason: error instanceof Error ? error.message : String(error) };
      }
    }
    tally[question.source].total += 1;
    if (outcome.label === 'PASS') tally[question.source].pass += 1;

    console.log(`${outcome.label.padEnd(7)} ${question.id}  ${question.question}`);
    if (outcome.label !== 'PASS') {
      console.log(`        ${outcome.reason}`);
      console.log(`        expected  ${preview(runQuery(database, question.expectedSql))}`);
      if (generatedResult) console.log(`        generated ${preview(generatedResult)}`);
      if (entry?.sql) console.log(`        sql       ${entry.sql.replace(/\s+/g, ' ')}`);
    }
  }

  const passed = tally.sample.pass + tally.extra.pass;
  const percent = Math.round((100 * passed) / QUESTIONS.length);
  console.log(`\nScore: ${passed}/${QUESTIONS.length} (${percent}%)`);
  console.log(`  sample questions: ${tally.sample.pass}/${tally.sample.total}`);
  console.log(`  extra questions:  ${tally.extra.pass}/${tally.extra.total}`);
}

const argument = process.argv[2];
if (!argument) {
  console.error('Usage: node evals/score-accuracy.mjs generated.json | --check-expected');
  process.exit(2);
}
const database = new Database(databasePath, { readonly: true, fileMustExist: true });
if (argument === '--check-expected') {
  process.exit(checkExpected(database) ? 0 : 1);
} else {
  score(database, argument);
}
