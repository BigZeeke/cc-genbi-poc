import { readFileSync } from 'fs';
import { join } from 'path';
import initSqlJs, { type Database } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildDashboardKpiQuery, buildDrillQuery, buildRegionQuery, buildTrendQuery,
  type SliceDimension,
} from './kpi-queries';
import { runQuery } from './db';
import { METRIC_CATALOG, SCHEMA_CONTEXT } from './schema';

const projectRoot = join(__dirname, '..');

interface Contact {
  full_date: string;
  year: number;
  month: number;
  month_name: string;
  region: string;
  country: string;
  state_province: string;
  channel_name: string;
  talk_time_sec: number;
  hold_time_sec: number;
  acw_time_sec: number;
  fcr_flag: number;
  transferred_flag: number;
  abandoned_flag: number;
  sla_met_flag: number;
  csat_score: number | null;
  nps_score: number | null;
  qa_score: number;
  sentiment_score: number;
  cost_usd: number;
  occupancy_pct: number;
}

let database: Database;
let contacts: Contact[];

beforeAll(async () => {
  const SQL = await initSqlJs();
  database = new SQL.Database(readFileSync(join(projectRoot, 'public', 'cc_mart.db')));
  contacts = runQuery(database, `
    SELECT d.full_date, d.year, d.month, d.month_name,
      g.region, g.country, g.state_province, ch.channel_name,
      f.talk_time_sec, f.hold_time_sec, f.acw_time_sec, f.fcr_flag, f.transferred_flag,
      f.abandoned_flag, f.sla_met_flag, f.csat_score, f.nps_score, f.qa_score,
      f.sentiment_score, f.cost_usd, f.occupancy_pct
    FROM fact_interactions f
    JOIN dim_date d ON f.date_key = d.date_key
    JOIN dim_geography g ON f.geo_key = g.geo_key
    JOIN dim_channel ch ON f.channel_key = ch.channel_key
  `).rows as unknown as Contact[];
});

// Reference calculations, written independently of the SQL formulas.
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const percent = (rows: Contact[], flag: keyof Contact) =>
  (100 * rows.reduce((sum, row) => sum + Number(row[flag]), 0)) / rows.length;
const rated = <Key extends 'csat_score' | 'nps_score'>(rows: Contact[], key: Key) =>
  rows.map((row) => row[key]).filter((value): value is number => value !== null);

function referenceNps(ratings: number[]): number {
  const promoters = ratings.filter((rating) => rating >= 9).length;
  const detractors = ratings.filter((rating) => rating <= 6).length;
  return (100 * (promoters - detractors)) / ratings.length;
}

// Rounding differences between SQLite and JavaScript can land on either side of a tie,
// so allow half of the last displayed digit.
function expectClose(actual: unknown, expected: number, digits: number) {
  expect(Math.abs(Number(actual) - expected)).toBeLessThanOrEqual(0.5 * 10 ** -digits + 1e-9);
}

function referenceKpis(rows: Contact[]) {
  return {
    volume: rows.length,
    aht: mean(rows.map((row) => row.talk_time_sec + row.hold_time_sec + row.acw_time_sec)),
    fcr: percent(rows, 'fcr_flag'),
    csat: mean(rated(rows, 'csat_score')),
    nps: referenceNps(rated(rows, 'nps_score')),
    sla: percent(rows, 'sla_met_flag'),
    abandonment: percent(rows, 'abandoned_flag'),
    occupancy: mean(rows.map((row) => row.occupancy_pct)),
    cost: mean(rows.map((row) => row.cost_usd)),
    qa: mean(rows.map((row) => row.qa_score)),
    sentiment: mean(rows.map((row) => row.sentiment_score)),
    transfer: percent(rows, 'transferred_flag'),
  };
}

const rows2025 = () => contacts.filter((contact) => contact.full_date >= '2025-01-01');
const query = (sql: string) => runQuery(database, sql).rows;

describe('dashboard KPIs', () => {
  it('match values calculated from raw contacts for all 12 KPIs', () => {
    const [actual] = query(buildDashboardKpiQuery());
    const expected = referenceKpis(rows2025());
    expect(Object.keys(actual)).toHaveLength(12);
    expect(actual.total_contacts).toBe(expected.volume);
    expectClose(actual.avg_aht_sec, expected.aht, 1);
    expectClose(actual.fcr_pct, expected.fcr, 1);
    expectClose(actual.avg_csat, expected.csat, 2);
    expectClose(actual.nps, expected.nps, 1);
    expectClose(actual.sla_pct, expected.sla, 1);
    expectClose(actual.abandonment_pct, expected.abandonment, 1);
    expectClose(actual.avg_occupancy, expected.occupancy, 1);
    expectClose(actual.cost_per_contact, expected.cost, 2);
    expectClose(actual.avg_qa, expected.qa, 1);
    expectClose(actual.avg_sentiment, expected.sentiment, 3);
    expectClose(actual.transfer_pct, expected.transfer, 1);
  });

  it('reports the expected 2025 headline values', () => {
    const [actual] = query(buildDashboardKpiQuery());
    expect(actual.nps).toBe(11.2);
    expect(actual.fcr_pct).toBe(76.2);
    expect(actual.transfer_pct).toBe(12.0);
  });
});

describe('drill reports', () => {
  const slices: Record<SliceDimension, keyof Contact> = {
    region: 'region',
    country: 'country',
    state_province: 'state_province',
    channel_name: 'channel_name',
  };

  for (const [sliceDimension, field] of Object.entries(slices) as [SliceDimension, keyof Contact][]) {
    it(`match raw contacts for every KPI when sliced by ${sliceDimension}`, () => {
      const actualRows = query(buildDrillQuery(sliceDimension));
      const groups = new Map<string, Contact[]>();
      for (const contact of rows2025()) {
        const key = String(contact[field]);
        const group = groups.get(key);
        if (group) group.push(contact);
        else groups.set(key, [contact]);
      }
      expect(actualRows).toHaveLength(groups.size);
      for (const actual of actualRows) {
        const expected = referenceKpis(groups.get(String(actual.dimension)) ?? []);
        expect(actual.volume).toBe(expected.volume);
        expectClose(actual.fcr, expected.fcr, 1);
        expectClose(actual.csat, expected.csat, 2);
        expectClose(actual.aht_sec, expected.aht, 0);
        expectClose(actual.sla, expected.sla, 1);
        expectClose(actual.abandonment, expected.abandonment, 1);
        expectClose(actual.occupancy, expected.occupancy, 1);
        expectClose(actual.cost, expected.cost, 2);
        expectClose(actual.qa, expected.qa, 1);
        expectClose(actual.nps, expected.nps, 1);
      }
    });
  }
});

describe('trend and region charts', () => {
  it('trend matches raw contacts by month', () => {
    const actualRows = query(buildTrendQuery());
    expect(actualRows).toHaveLength(12);
    for (const actual of actualRows) {
      const expected = referenceKpis(
        contacts.filter((contact) => contact.year === 2025 && contact.month === actual.month),
      );
      expectClose(actual.fcr, expected.fcr, 1);
      expectClose(actual.csat, expected.csat, 2);
      expectClose(actual.sla, expected.sla, 1);
      expectClose(actual.aht_min, expected.aht / 60, 1);
    }
  });

  it('region matches raw contacts', () => {
    const actualRows = query(buildRegionQuery());
    expect(actualRows).toHaveLength(4);
    for (const actual of actualRows) {
      const expected = referenceKpis(rows2025().filter((contact) => contact.region === actual.region));
      expect(actual.volume).toBe(expected.volume);
      expectClose(actual.fcr, expected.fcr, 1);
      expectClose(actual.csat, expected.csat, 2);
      expectClose(actual.abandonment, expected.abandonment, 1);
      expectClose(actual.cost, expected.cost, 2);
    }
  });
});

describe('NPS formula', () => {
  async function npsOf(ratings: (number | null)[]) {
    const SQL = await initSqlJs();
    const small = new SQL.Database();
    small.run('CREATE TABLE fact_interactions (nps_score INTEGER)');
    for (const rating of ratings) small.run('INSERT INTO fact_interactions VALUES (?)', [rating]);
    const [{ nps }] = runQuery(small, `SELECT ${METRIC_CATALOG.nps.formula} AS nps FROM fact_interactions`).rows;
    small.close();
    return nps;
  }

  it('is promoters minus detractors over rated contacts, ignoring nulls', async () => {
    // 2 promoters (9, 10), 3 detractors (0, 6, 6), 2 passives (7, 8), 2 unrated:
    // 100 * (2 - 3) / 7 = -14.285... -> -14.3
    expect(await npsOf([9, 10, 0, 6, 6, 7, 8, null, null])).toBe(-14.3);
  });

  it('is 100 when every rating is a promoter', async () => {
    expect(await npsOf([9, 10, 10, null])).toBe(100);
  });

  it('is -100 when every rating is a detractor', async () => {
    expect(await npsOf([0, 3, 6, null])).toBe(-100);
  });

  it('is 0 when only passives rated', async () => {
    expect(await npsOf([7, 8])).toBe(0);
  });

  it('is null when nothing is rated', async () => {
    expect(await npsOf([null, null])).toBeNull();
  });
});

describe('v_kpi_by_geo_date', () => {
  it('has an nps column that follows the catalog formula and no avg_nps', () => {
    const [{ viewColumns }] = query(
      `SELECT group_concat(name) AS viewColumns FROM pragma_table_info('v_kpi_by_geo_date')`,
    );
    expect(String(viewColumns).split(',')).toContain('nps');
    expect(String(viewColumns)).not.toContain('avg_nps');

    const fromView = query(`
      SELECT full_date, site_name, channel_name, nps FROM v_kpi_by_geo_date
      WHERE full_date = '2025-06-15' ORDER BY site_name, channel_name`);
    const fromFacts = query(`
      SELECT d.full_date, g.site_name, ch.channel_name, ${METRIC_CATALOG.nps.formula} AS nps
      FROM fact_interactions f
      JOIN dim_date d ON f.date_key = d.date_key
      JOIN dim_geography g ON f.geo_key = g.geo_key
      JOIN dim_channel ch ON f.channel_key = ch.channel_key
      WHERE d.full_date = '2025-06-15'
      GROUP BY d.full_date, g.site_name, ch.channel_name ORDER BY g.site_name, ch.channel_name`);
    expect(fromView.length).toBeGreaterThan(0);
    expect(fromView).toEqual(fromFacts);
  });
});

describe('SCHEMA_CONTEXT', () => {
  it('contains the standard NPS formula', () => {
    expect(SCHEMA_CONTEXT).toContain(METRIC_CATALOG.nps.formula);
    expect(SCHEMA_CONTEXT).toContain('nps_score >= 9');
    expect(SCHEMA_CONTEXT).toContain('nps_score <= 6');
  });

  it('no longer mentions avg_nps', () => {
    expect(SCHEMA_CONTEXT).not.toContain('avg_nps');
  });

  it('tells the model never to re-aggregate view columns', () => {
    expect(SCHEMA_CONTEXT).toContain('Never average');
  });
});
