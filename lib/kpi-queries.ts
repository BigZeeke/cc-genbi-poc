import { METRIC_CATALOG } from './schema';

export type SliceDimension = 'region' | 'country' | 'state_province' | 'channel_name';

// Every KPI is computed from raw contacts, never by averaging the rounded
// values in v_kpi_by_geo_date. Formulas come from METRIC_CATALOG only.
const formula = (metric: keyof typeof METRIC_CATALOG) => METRIC_CATALOG[metric].formula;

const FROM_CONTACTS = `
  FROM fact_interactions f
  JOIN dim_date      d  ON f.date_key    = d.date_key
  JOIN dim_geography g  ON f.geo_key     = g.geo_key
  JOIN dim_channel   ch ON f.channel_key = ch.channel_key`;

const FROM_2025 = `${FROM_CONTACTS}
  WHERE d.full_date >= '2025-01-01'`;

export function buildDashboardKpiQuery(): string {
  return `
    SELECT ${formula('volume')} AS total_contacts,
      ROUND(${formula('aht')}, 1) AS avg_aht_sec,
      ${formula('fcr')} AS fcr_pct,
      ${formula('csat')} AS avg_csat,
      ${formula('nps')} AS nps,
      ${formula('sla')} AS sla_pct,
      ${formula('abandonment')} AS abandonment_pct,
      ${formula('occupancy')} AS avg_occupancy,
      ${formula('cost_per_contact')} AS cost_per_contact,
      ${formula('qa_score')} AS avg_qa,
      ${formula('sentiment')} AS avg_sentiment,
      ${formula('transfer_rate')} AS transfer_pct
    ${FROM_2025}`;
}

export function buildTrendQuery(): string {
  return `
    SELECT d.month_name, d.month,
      ${formula('fcr')} AS fcr,
      ${formula('csat')} AS csat,
      ${formula('sla')} AS sla,
      ROUND(${formula('aht')} / 60.0, 1) AS aht_min
    ${FROM_CONTACTS}
    WHERE d.year = 2025
    GROUP BY d.month, d.month_name ORDER BY d.month`;
}

export function buildRegionQuery(): string {
  return `
    SELECT g.region,
      ${formula('fcr')} AS fcr,
      ${formula('csat')} AS csat,
      ${formula('abandonment')} AS abandonment,
      ${formula('cost_per_contact')} AS cost,
      ${formula('volume')} AS volume
    ${FROM_2025}
    GROUP BY g.region ORDER BY volume DESC`;
}

const SLICE_COLUMN: Record<SliceDimension, string> = {
  region: 'g.region',
  country: 'g.country',
  state_province: 'g.state_province',
  channel_name: 'ch.channel_name',
};

export function buildDrillQuery(sliceDimension: SliceDimension): string {
  const column = SLICE_COLUMN[sliceDimension];
  return `
    SELECT ${column} AS dimension,
      ${formula('volume')} AS volume,
      ${formula('fcr')} AS fcr,
      ${formula('csat')} AS csat,
      ROUND(${formula('aht')}, 0) AS aht_sec,
      ${formula('sla')} AS sla,
      ${formula('abandonment')} AS abandonment,
      ${formula('occupancy')} AS occupancy,
      ${formula('cost_per_contact')} AS cost,
      ${formula('qa_score')} AS qa,
      ${formula('nps')} AS nps
    ${FROM_2025}
    GROUP BY ${column} ORDER BY volume DESC`;
}
