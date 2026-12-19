import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SEED_SCRIPT = join(__dirname, 'seed.mjs');
const COMMITTED_DB = join(__dirname, 'public', 'cc_mart.db');
const TIME_ZONES = ['UTC', 'America/Los_Angeles', 'Asia/Tokyo'];
const BUILD_TIMEOUT_MS = 60_000;

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

interface DateRow {
  date_key: number;
  full_date: string;
  year: number;
  quarter: number;
  month: number;
  month_name: string;
  week: number;
  day_of_week: number;
  day_name: string;
  is_weekend: number;
}

let workFolder: string;

function buildDatabase(outputPath: string, timeZone: string): void {
  execFileSync('node', [SEED_SCRIPT, outputPath], {
    env: { ...process.env, TZ: timeZone },
    stdio: 'pipe',
  });
}

function expectedDateRows(): DateRow[] {
  const rows: DateRow[] = [];
  const end = Date.UTC(2025, 11, 31);
  for (let time = Date.UTC(2024, 0, 1); time <= end; time += 24 * 60 * 60 * 1000) {
    const date = new Date(time);
    const isoDate = date.toISOString().slice(0, 10);
    const weekday = date.getUTCDay();
    rows.push({
      date_key: Number(isoDate.replaceAll('-', '')),
      full_date: isoDate,
      year: date.getUTCFullYear(),
      quarter: Math.floor(date.getUTCMonth() / 3) + 1,
      month: date.getUTCMonth() + 1,
      month_name: MONTH_NAMES[date.getUTCMonth()],
      week: Math.ceil(date.getUTCDate() / 7),
      day_of_week: weekday,
      day_name: DAY_NAMES[weekday],
      is_weekend: weekday === 0 || weekday === 6 ? 1 : 0,
    });
  }
  return rows;
}

function readDateRows(databasePath: string): DateRow[] {
  const database = new Database(databasePath, { readonly: true });
  try {
    return database.prepare('SELECT * FROM dim_date ORDER BY date_key').all() as DateRow[];
  } finally {
    database.close();
  }
}

// Table contents only, never file bytes: a SQLite upgrade can change bytes without changing data.
function dumpContents(databasePath: string): Record<string, unknown[]> {
  const database = new Database(databasePath, { readonly: true });
  try {
    const names = (database
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as { name: string }[]).map((row) => row.name);
    const contents: Record<string, unknown[]> = {};
    for (const name of names) {
      contents[name] = database.prepare(`SELECT * FROM "${name}"`).all();
    }
    return contents;
  } finally {
    database.close();
  }
}

beforeAll(() => {
  workFolder = mkdtempSync(join(tmpdir(), 'cc-genbi-seed-'));
});

afterAll(() => {
  rmSync(workFolder, { recursive: true, force: true });
});

describe('dim_date from a fresh build', () => {
  it.each(TIME_ZONES)('has 731 correct dates with no gaps when TZ=%s', (timeZone) => {
    const outputPath = join(workFolder, `dates-${timeZone.replace('/', '_')}.db`);
    buildDatabase(outputPath, timeZone);

    const actual = readDateRows(outputPath);
    expect(actual).toHaveLength(731);
    expect(actual[0].full_date).toBe('2024-01-01');
    expect(actual[actual.length - 1].full_date).toBe('2025-12-31');
    expect(actual).toEqual(expectedDateRows());
  }, BUILD_TIMEOUT_MS);
});

describe('determinism', () => {
  it('two builds contain identical data, even in different time zones', () => {
    const first = join(workFolder, 'first.db');
    const second = join(workFolder, 'second.db');
    buildDatabase(first, 'UTC');
    buildDatabase(second, 'Asia/Tokyo');

    expect(dumpContents(second)).toEqual(dumpContents(first));
  }, BUILD_TIMEOUT_MS * 2);
});

describe('committed public/cc_mart.db', () => {
  it('has 731 correct dates with no gaps', () => {
    expect(readDateRows(COMMITTED_DB)).toEqual(expectedDateRows());
  });

  it('ships without -wal or -shm files and is not in WAL mode', () => {
    expect(existsSync(`${COMMITTED_DB}-wal`)).toBe(false);
    expect(existsSync(`${COMMITTED_DB}-shm`)).toBe(false);
    const database = new Database(COMMITTED_DB, { readonly: true });
    try {
      expect(database.pragma('journal_mode', { simple: true })).not.toBe('wal');
    } finally {
      database.close();
    }
  });

  it('has the same contents as a fresh build of seed.mjs', () => {
    const outputPath = join(workFolder, 'fresh-for-committed.db');
    buildDatabase(outputPath, 'UTC');

    expect(dumpContents(COMMITTED_DB)).toEqual(dumpContents(outputPath));
  }, BUILD_TIMEOUT_MS);
});

describe('safe replace', () => {
  it('leaves the target alone and removes the temp file when the final rename fails', () => {
    // An existing directory as the output path: the build runs, only the rename fails.
    const targetDirectory = join(workFolder, 'target-is-a-directory');
    mkdirSync(targetDirectory);
    const markerPath = join(targetDirectory, 'marker.txt');
    writeFileSync(markerPath, 'keep me');

    const result = spawnSync('node', [SEED_SCRIPT, targetDirectory], { encoding: 'utf8' });

    expect(result.status).not.toBe(0);
    expect(readdirSync(targetDirectory)).toEqual(['marker.txt']);
    const leftovers = readdirSync(workFolder).filter((name) => name.startsWith('target-is-a-directory.tmp-'));
    expect(leftovers).toEqual([]);
  }, BUILD_TIMEOUT_MS);
});
