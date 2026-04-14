import type { Database, SqlJsStatic } from 'sql.js';

let SQL: SqlJsStatic | null = null;
let db: Database | null = null;

export async function getDB(): Promise<Database> {
  if (db) return db;

  // Load sql.js WASM
  const initSqlJs = (await import('sql.js')).default;
  SQL = await initSqlJs({
    locateFile: () => '/sql-wasm.wasm',
  });

  // Fetch the pre-seeded database file
  const response = await fetch('/cc_mart.db');
  const buffer = await response.arrayBuffer();
  db = new SQL.Database(new Uint8Array(buffer));

  return db;
}

export function runQuery(db: Database, sql: string): {
  columns: string[];
  rows: Record<string, unknown>[];
} {
  try {
    const results = db.exec(sql);
    if (!results || results.length === 0) {
      return { columns: [], rows: [] };
    }

    const { columns, values } = results[0];
    const rows = values.map((row) => {
      const obj: Record<string, unknown> = {};
      columns.forEach((col, i) => { obj[col] = row[i]; });
      return obj;
    });

    return { columns, rows };
  } catch (err) {
    throw new Error(`SQL Error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function formatValue(value: unknown, column: string): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') {
    if (column.includes('pct') || column.includes('_pct')) {
      return `${value.toFixed(1)}%`;
    }
    if (column.includes('cost') || column.includes('usd')) {
      return `$${value.toFixed(2)}`;
    }
    if (column.includes('sec')) {
      const m = Math.floor(Number(value) / 60);
      const s = Math.round(Number(value) % 60);
      return m > 0 ? `${m}m ${s}s` : `${s}s`;
    }
    if (Number.isInteger(value)) return value.toLocaleString();
    return value.toFixed(2);
  }
  return String(value);
}