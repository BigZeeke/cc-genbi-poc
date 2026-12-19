'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { getDB, runQuery, formatValue } from '@/lib/db';
import type { Database } from 'sql.js';
import { SUGGESTED_QUESTIONS } from '@/lib/schema';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis,
  Tooltip, ResponsiveContainer, CartesianGrid, Legend
} from 'recharts';

type Mode = 'dashboard' | 'ai' | 'drill';
type SliceDimension = 'region' | 'country' | 'state_province' | 'channel_name';

interface KPIData {
  total_contacts: number;
  avg_aht_sec: number;
  fcr_pct: number;
  avg_csat: number;
  avg_nps: number;
  sla_pct: number;
  abandonment_pct: number;
  avg_occupancy: number;
  cost_per_contact: number;
  avg_qa: number;
  avg_sentiment: number;
  transfer_pct: number;
}

interface DatabaseCounts {
  interactions: number;
  sites: number;
  agents: number;
  dates: number;
  regions: number;
}

interface TrendRow {
  month_name: string;
  month: number;
  fcr: number;
  csat: number;
  sla: number;
  aht_min: number;
}

interface RegionRow {
  region: string;
  fcr: number;
  csat: number;
  abandonment: number;
  cost: number;
  volume: number;
}

interface DrillRow {
  dimension: string;
  volume: number;
  fcr: number;
  csat: number;
  aht_sec: number;
  sla: number;
  abandonment: number;
  occupancy: number;
  cost: number;
  qa: number;
  nps: number;
}

interface QueryResults {
  columns: string[];
  rows: Record<string, unknown>[];
}

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
}

const C = {
  bgBase:       '#080b0f',
  bgSurface:    '#0e1318',
  bgElevated:   '#141c24',
  bgOverlay:    '#1a2533',
  accent:       '#00d4b4',
  accentDim:    'rgba(0,212,180,0.12)',
  good:         '#22d3a0',
  warning:      '#f59e0b',
  critical:     '#f43f5e',
  textPrimary:  '#f8fafc',
  textSecondary:'#cbd5e1',
  textMuted:    '#64748b',
  border:       'rgba(255,255,255,0.08)',
  borderStrong: 'rgba(255,255,255,0.15)',
};

const FONT_DISPLAY = "'Syne', sans-serif";
const FONT_MONO    = "'DM Mono', monospace";
const FONT_BODY    = "'Inter', sans-serif";

const CustomTooltip = ({ active, payload, label }: CustomTooltipProps) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{
      background: C.bgElevated, border: `1px solid ${C.borderStrong}`,
      borderRadius: 6, padding: '10px 14px', fontSize: 13, fontFamily: FONT_MONO,
    }}>
      <div style={{ color: C.textMuted, marginBottom: 6 }}>{label}</div>
      {payload.map((p, i) => (
        <div key={i} style={{ color: p.color, marginBottom: 2 }}>
          {p.name}: <strong>{typeof p.value === 'number' ? p.value.toFixed(1) : p.value}</strong>
        </div>
      ))}
    </div>
  );
};

function StatusBadge({ value, thresholds, lowerIsBetter = false }: {
  value: number;
  thresholds: { good: number; warning: number };
  lowerIsBetter?: boolean;
}) {
  let color = C.critical;
  let bg = 'rgba(244,63,94,0.12)';
  const isGood    = lowerIsBetter ? value <= thresholds.good    : value >= thresholds.good;
  const isWarning = lowerIsBetter ? value <= thresholds.warning : value >= thresholds.warning;
  if (isGood)    { color = C.good;    bg = 'rgba(34,211,160,0.12)'; }
  else if (isWarning) { color = C.warning; bg = 'rgba(245,158,11,0.12)'; }
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center',
      padding: '2px 8px', borderRadius: 4,
      fontSize: 12, fontWeight: 600, fontFamily: FONT_MONO,
      color, background: bg,
    }}>{value}%</span>
  );
}

export default function Home() {
  const [db, setDb]           = useState<Database | null>(null);
  const [dbLoading, setDbLoading] = useState(true);
  const [mode, setMode]       = useState<Mode>('dashboard');

  const [question, setQuestion]     = useState('');
  const [aiLoading, setAiLoading]   = useState(false);
  const [generatedSQL, setGeneratedSQL] = useState('');
  const [queryResults, setQueryResults] = useState<QueryResults | null>(null);
  const [narrative, setNarrative]   = useState('');
const [suggestions, setSuggestions] = useState<string[]>(SUGGESTED_QUESTIONS.slice(0, 10));  const [sqlVisible, setSqlVisible] = useState(false);
  const [queryError, setQueryError] = useState('');

  const [sliceDim, setSliceDim]   = useState<SliceDimension>('region');

  useEffect(() => {
    getDB().then(database => { setDb(database); setDbLoading(false); })
           .catch(() => setDbLoading(false));
  }, []);

  const kpis = useMemo<Partial<KPIData>>(() => {
    if (!db) return {};
    try {
      const { rows } = runQuery(db, `
        SELECT SUM(total_contacts) AS total_contacts,
          ROUND(AVG(avg_aht_sec),1) AS avg_aht_sec,
          ROUND(AVG(fcr_pct),1) AS fcr_pct,
          ROUND(AVG(avg_csat),2) AS avg_csat,
          ROUND(AVG(avg_nps),1) AS avg_nps,
          ROUND(AVG(sla_pct),1) AS sla_pct,
          ROUND(AVG(abandonment_pct),1) AS abandonment_pct,
          ROUND(AVG(avg_occupancy),1) AS avg_occupancy,
          ROUND(AVG(cost_per_contact),2) AS cost_per_contact,
          ROUND(AVG(avg_qa),1) AS avg_qa,
          ROUND(AVG(avg_sentiment),3) AS avg_sentiment,
          ROUND(AVG(transfer_pct),1) AS transfer_pct
        FROM v_kpi_by_geo_date WHERE full_date >= '2025-01-01'
      `);
      if (rows[0]) return rows[0] as Partial<KPIData>;
    } catch(e) { console.error(e); }
    return {};
  }, [db]);

  const databaseCounts = useMemo<DatabaseCounts | null>(() => {
    if (!db) return null;
    try {
      const { rows } = runQuery(db, `
        SELECT
          (SELECT COUNT(*) FROM fact_interactions) AS interactions,
          (SELECT COUNT(*) FROM dim_geography) AS sites,
          (SELECT COUNT(*) FROM dim_agent) AS agents,
          (SELECT COUNT(*) FROM dim_date) AS dates,
          (SELECT COUNT(DISTINCT region) FROM dim_geography) AS regions
      `);
      if (rows[0]) return rows[0] as unknown as DatabaseCounts;
    } catch(e) { console.error(e); }
    return null;
  }, [db]);

  // Nearest thousand, so the header, sidebar and README agree.
  const interactionsLabel = databaseCounts
    ? `${Math.round(databaseCounts.interactions / 1000)}K` : '—';

  const trendData = useMemo<TrendRow[]>(() => {
    if (!db) return [];
    try {
      const { rows } = runQuery(db, `
        SELECT month_name, month,
          ROUND(AVG(fcr_pct),1) AS fcr,
          ROUND(AVG(avg_csat),2) AS csat,
          ROUND(AVG(sla_pct),1) AS sla,
          ROUND(AVG(avg_aht_sec/60.0),1) AS aht_min
        FROM v_kpi_by_geo_date WHERE year=2025
        GROUP BY month, month_name ORDER BY month
      `);
      return rows as unknown as TrendRow[];
    } catch(e) { console.error(e); }
    return [];
  }, [db]);

  const regionData = useMemo<RegionRow[]>(() => {
    if (!db) return [];
    try {
      const { rows } = runQuery(db, `
        SELECT region,
          ROUND(AVG(fcr_pct),1) AS fcr,
          ROUND(AVG(avg_csat),2) AS csat,
          ROUND(AVG(abandonment_pct),1) AS abandonment,
          ROUND(AVG(cost_per_contact),2) AS cost,
          SUM(total_contacts) AS volume
        FROM v_kpi_by_geo_date WHERE full_date >= '2025-01-01'
        GROUP BY region ORDER BY volume DESC
      `);
      return rows as unknown as RegionRow[];
    } catch(e) { console.error(e); }
    return [];
  }, [db]);

  const drillData = useMemo<DrillRow[]>(() => {
    if (!db || mode !== 'drill') return [];
    try {
      const { rows } = runQuery(db, `
        SELECT ${sliceDim} AS dimension,
          SUM(total_contacts) AS volume,
          ROUND(AVG(fcr_pct),1) AS fcr,
          ROUND(AVG(avg_csat),2) AS csat,
          ROUND(AVG(avg_aht_sec),0) AS aht_sec,
          ROUND(AVG(sla_pct),1) AS sla,
          ROUND(AVG(abandonment_pct),1) AS abandonment,
          ROUND(AVG(avg_occupancy),1) AS occupancy,
          ROUND(AVG(cost_per_contact),2) AS cost,
          ROUND(AVG(avg_qa),1) AS qa,
          ROUND(AVG(avg_nps),1) AS nps
        FROM v_kpi_by_geo_date WHERE full_date >= '2025-01-01'
        GROUP BY ${sliceDim} ORDER BY volume DESC
      `);
      return rows as unknown as DrillRow[];
    } catch(e) { console.error(e); }
    return [];
  }, [db, mode, sliceDim]);

  const handleAIQuery = useCallback(async (q: string) => {
    if (!db || !q.trim()) return;
    setAiLoading(true); setQueryError(''); setQueryResults(null);
    setNarrative(''); setGeneratedSQL(''); setSqlVisible(false);
    try {
      const sqlRes = await fetch('/api/ai', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, mode: 'sql' }),
      });
      const { sql, error: sqlErr } = await sqlRes.json();
      if (sqlErr) throw new Error(sqlErr);
      setGeneratedSQL(sql);
      const results = runQuery(db, sql);
      setQueryResults(results);
      const narRes = await fetch('/api/ai', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, mode: 'narrative', results: results.rows }),
      });
      const { narrative: nar } = await narRes.json();
      setNarrative(nar);
      const sugRes = await fetch('/api/ai', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, mode: 'suggestions' }),
      });
      const { suggestions: sugs } = await sugRes.json();
      if (sugs?.length) setSuggestions(sugs);
    } catch(err) {
      setQueryError(err instanceof Error ? err.message : 'Query failed');
    } finally {
      setAiLoading(false);
    }
  }, [db]);

  if (dbLoading) return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', height: '100vh', background: C.bgBase, gap: 16,
    }}>
      <div style={{ fontFamily: FONT_DISPLAY, fontSize: 24, fontWeight: 800, color: C.accent }}>
        CC GENBI
      </div>
      <div style={{ width: 200, height: 3, background: C.bgOverlay, borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ width: '60%', height: '100%', background: C.accent, borderRadius: 2,
          animation: 'shimmer 1.5s infinite' }} />
      </div>
      <div style={{ fontSize: 13, color: C.textMuted, fontFamily: FONT_MONO }}>
        Loading data mart...
      </div>
    </div>
  );

  const navItems: { id: Mode; label: string; icon: string }[] = [
    { id: 'dashboard', label: 'Command Dashboard', icon: '▦' },
    { id: 'ai',        label: 'AI Analyst',        icon: '◈' },
    { id: 'drill',     label: 'Drill Reports',      icon: '◉' },
  ];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr',
      gridTemplateRows: '56px 1fr', minHeight: '100vh',
      background: C.bgBase, fontFamily: FONT_BODY }}>

      {/* ── HEADER ── */}
      <div style={{
        gridColumn: '1 / -1', gridRow: '1',
        display: 'flex', alignItems: 'center', gap: 12,
        padding: '0 24px',
        background: C.bgSurface,
        borderBottom: `1px solid ${C.border}`,
        position: 'sticky', top: 0, zIndex: 50,
      }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: 18, fontWeight: 800,
          color: C.accent, letterSpacing: '0.08em' }}>CC GENBI</div>
        <div style={{ width: 1, height: 20, background: C.border }} />
        <div style={{ fontSize: 13, color: C.textMuted, fontFamily: FONT_MONO }}>
          Global Contact Center Intelligence
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5,
            padding: '3px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600,
            background: 'rgba(34,211,160,0.12)', color: C.good, fontFamily: FONT_MONO }}>
            ● LIVE
          </span>
          <span style={{ fontSize: 12, color: C.textMuted, fontFamily: FONT_MONO }}>
            {interactionsLabel} interactions · {databaseCounts?.sites ?? '—'} sites · {databaseCounts?.regions ?? '—'} regions
          </span>
        </div>
      </div>

      {/* ── NAV ── */}
      <div style={{
        gridRow: '2', background: C.bgSurface,
        borderRight: `1px solid ${C.border}`,
        padding: '16px 0',
        position: 'sticky', top: 56,
        height: 'calc(100vh - 56px)',
        overflowY: 'auto',
      }}>
        <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.12em',
          textTransform: 'uppercase', color: C.textMuted, padding: '0 20px 8px' }}>
          Analytics
        </div>
        {navItems.map(item => (
          <div key={item.id}
            onClick={() => setMode(item.id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '10px 20px', fontSize: 14, fontWeight: 500,
              cursor: 'pointer', transition: 'all 0.15s',
              borderLeft: `2px solid ${mode === item.id ? C.accent : 'transparent'}`,
              background: mode === item.id ? C.accentDim : 'transparent',
              color: mode === item.id ? C.accent : C.textSecondary,
            }}>
            <span style={{ fontFamily: FONT_MONO, fontSize: 16 }}>{item.icon}</span>
            {item.label}
          </div>
        ))}

        <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.12em',
          textTransform: 'uppercase', color: C.textMuted,
          padding: '20px 20px 8px' }}>
          Data Mart
        </div>
        <div style={{ padding: '0 20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6,
            fontSize: 12, color: C.textSecondary, marginBottom: 8 }}>
            <span style={{ color: C.good }}>●</span> cc_mart.db
          </div>
          {[['fact_interactions', interactionsLabel],['dim_geography', String(databaseCounts?.sites ?? '—')],
            ['dim_agent', String(databaseCounts?.agents ?? '—')],['dim_date', String(databaseCounts?.dates ?? '—')]].map(([t,n]) => (
            <div key={t} style={{ display: 'flex', justifyContent: 'space-between',
              fontSize: 11, color: C.textMuted, padding: '3px 0', fontFamily: FONT_MONO }}>
              <span>{t}</span>
              <span style={{ color: C.accent }}>{n}</span>
            </div>
          ))}
        </div>
      </div>

      {/* ── MAIN ── */}
      <div style={{
        gridRow: '2', padding: '28px 32px',
        overflowY: 'auto', height: 'calc(100vh - 56px)',
        color: C.textPrimary,
      }}>

        {/* ════════════ DASHBOARD ════════════ */}
        {mode === 'dashboard' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between',
              alignItems: 'flex-start', marginBottom: 24 }}>
              <div>
                <div style={{ fontFamily: FONT_DISPLAY, fontSize: 22,
                  fontWeight: 700, color: C.textPrimary }}>Command Dashboard</div>
                <div style={{ fontSize: 13, color: C.textMuted, marginTop: 4 }}>
                  Global KPIs · YTD 2025 · All regions · All channels
                </div>
              </div>
              <div style={{ fontSize: 12, color: C.textMuted, fontFamily: FONT_MONO }}>
                {new Date().toLocaleDateString()}
              </div>
            </div>

            {/* KPI Grid */}
            <div style={{ display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))',
              gap: 12, marginBottom: 28 }}>
              {[
                { label: 'Total Contacts',   value: kpis.total_contacts?.toLocaleString() ?? '—', unit: 'contacts',  accent: C.accent },
                { label: 'First Call Res.',  value: `${kpis.fcr_pct ?? '—'}%`,                    unit: 'FCR rate',  accent: Number(kpis.fcr_pct) >= 80 ? C.good : Number(kpis.fcr_pct) >= 70 ? C.warning : C.critical },
                { label: 'CSAT Score',       value: `${kpis.avg_csat ?? '—'}`,                    unit: '/ 5.0 scale', accent: Number(kpis.avg_csat) >= 4.2 ? C.good : Number(kpis.avg_csat) >= 3.8 ? C.warning : C.critical },
                { label: 'NPS Score',        value: `${kpis.avg_nps ?? '—'}`,                     unit: '/ 10 scale', accent: Number(kpis.avg_nps) >= 7.5 ? C.good : Number(kpis.avg_nps) >= 6 ? C.warning : C.critical },
                { label: 'Avg Handle Time',  value: `${Math.round((kpis.avg_aht_sec ?? 0)/60)}m`, unit: 'minutes avg', accent: C.warning },
                { label: 'Service Level',    value: `${kpis.sla_pct ?? '—'}%`,                    unit: 'SLA met',   accent: Number(kpis.sla_pct) >= 85 ? C.good : C.warning },
                { label: 'Abandonment',      value: `${kpis.abandonment_pct ?? '—'}%`,            unit: 'abandon rate', accent: Number(kpis.abandonment_pct) <= 5 ? C.good : Number(kpis.abandonment_pct) <= 8 ? C.warning : C.critical },
                { label: 'Occupancy',        value: `${kpis.avg_occupancy ?? '—'}%`,              unit: 'agent util.', accent: C.accent },
                { label: 'Cost / Contact',   value: `$${kpis.cost_per_contact ?? '—'}`,           unit: 'USD avg',   accent: C.accent },
                { label: 'QA Score',         value: `${kpis.avg_qa ?? '—'}`,                      unit: '/ 100',     accent: Number(kpis.avg_qa) >= 90 ? C.good : C.warning },
                { label: 'Sentiment',        value: `${kpis.avg_sentiment ?? '—'}`,               unit: 'index',     accent: C.accent },
                { label: 'Transfer Rate',    value: `${kpis.transfer_pct ?? '—'}%`,               unit: 'xfer rate', accent: Number(kpis.transfer_pct) <= 8 ? C.good : C.warning },
              ].map((card, i) => (
                <div key={i} style={{
                  background: C.bgSurface, border: `1px solid ${C.border}`,
                  borderTop: `2px solid ${card.accent}`,
                  borderRadius: 8, padding: '16px 18px',
                }}>
                  <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.07em',
                    textTransform: 'uppercase', color: C.textMuted, marginBottom: 8 }}>
                    {card.label}
                  </div>
                  <div style={{ fontFamily: FONT_DISPLAY, fontSize: 28,
                    fontWeight: 700, color: C.textPrimary, lineHeight: 1 }}>
                    {card.value}
                  </div>
                  <div style={{ fontSize: 12, color: C.textMuted,
                    fontFamily: FONT_MONO, marginTop: 6 }}>
                    {card.unit}
                  </div>
                </div>
              ))}
            </div>

            {/* Charts row 1 */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
              <div style={{ background: C.bgSurface, border: `1px solid ${C.border}`,
                borderRadius: 8, padding: 20 }}>
                <div style={{ fontFamily: FONT_DISPLAY, fontSize: 15,
                  fontWeight: 600, color: C.textPrimary, marginBottom: 4 }}>
                  FCR & SLA Trend
                </div>
                <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 16 }}>
                  Monthly 2025 — First Contact Resolution vs Service Level %
                </div>
                <ResponsiveContainer width="100%" height={220}>
                  <LineChart data={trendData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                    <XAxis dataKey="month_name"
                      tick={{ fontSize: 12, fill: C.textSecondary, fontFamily: FONT_MONO }}
                      tickFormatter={v => v.slice(0,3)} />
                    <YAxis tick={{ fontSize: 12, fill: C.textSecondary, fontFamily: FONT_MONO }} domain={[60,100]} />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 12, fontFamily: FONT_MONO }} />
                    <Line type="monotone" dataKey="fcr" stroke={C.accent} strokeWidth={2} dot={false} name="FCR %" />
                    <Line type="monotone" dataKey="sla" stroke={C.warning} strokeWidth={2} dot={false} name="SLA %" />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div style={{ background: C.bgSurface, border: `1px solid ${C.border}`,
                borderRadius: 8, padding: 20 }}>
                <div style={{ fontFamily: FONT_DISPLAY, fontSize: 15,
                  fontWeight: 600, color: C.textPrimary, marginBottom: 4 }}>
                  CSAT by Region
                </div>
                <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 16 }}>
                  YTD 2025 — Average customer satisfaction score
                </div>
                <ResponsiveContainer width="100%" height={220}>
                  <BarChart data={regionData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                    <XAxis dataKey="region" tick={{ fontSize: 12, fill: C.textSecondary, fontFamily: FONT_MONO }} />
                    <YAxis tick={{ fontSize: 12, fill: C.textSecondary, fontFamily: FONT_MONO }} domain={[3,4.5]} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="csat" fill={C.accent} radius={[4,4,0,0]} name="CSAT" opacity={0.85} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Charts row 2 */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div style={{ background: C.bgSurface, border: `1px solid ${C.border}`,
                borderRadius: 8, padding: 20 }}>
                <div style={{ fontFamily: FONT_DISPLAY, fontSize: 15,
                  fontWeight: 600, color: C.textPrimary, marginBottom: 4 }}>
                  AHT Trend
                </div>
                <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 16 }}>
                  Monthly 2025 — Average Handle Time in minutes
                </div>
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={trendData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                    <XAxis dataKey="month_name"
                      tick={{ fontSize: 12, fill: C.textSecondary, fontFamily: FONT_MONO }}
                      tickFormatter={v => v.slice(0,3)} />
                    <YAxis tick={{ fontSize: 12, fill: C.textSecondary, fontFamily: FONT_MONO }} />
                    <Tooltip content={<CustomTooltip />} />
                    <Line type="monotone" dataKey="aht_min" stroke={C.critical} strokeWidth={2} dot={false} name="AHT (min)" />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div style={{ background: C.bgSurface, border: `1px solid ${C.border}`,
                borderRadius: 8, padding: 20 }}>
                <div style={{ fontFamily: FONT_DISPLAY, fontSize: 15,
                  fontWeight: 600, color: C.textPrimary, marginBottom: 4 }}>
                  FCR by Region
                </div>
                <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 16 }}>
                  YTD 2025 — First Contact Resolution %
                </div>
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={regionData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                    <XAxis dataKey="region" tick={{ fontSize: 12, fill: C.textSecondary, fontFamily: FONT_MONO }} />
                    <YAxis tick={{ fontSize: 12, fill: C.textSecondary, fontFamily: FONT_MONO }} domain={[60,90]} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="fcr" fill={C.warning} radius={[4,4,0,0]} name="FCR %" opacity={0.85} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </>
        )}

        {/* ════════════ AI ANALYST ════════════ */}
        {mode === 'ai' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between',
              alignItems: 'flex-start', marginBottom: 24 }}>
              <div>
                <div style={{ fontFamily: FONT_DISPLAY, fontSize: 22,
                  fontWeight: 700, color: C.textPrimary }}>AI Analyst</div>
                <div style={{ fontSize: 13, color: C.textMuted, marginTop: 4 }}>
                  Ask anything about your contact center data in plain English
                </div>
              </div>
              {queryResults || queryError || narrative ? (
                <button
                  onClick={() => {
                    setQuestion('');
                    setQueryResults(null);
                    setNarrative('');
                    setGeneratedSQL('');
                    setQueryError('');
                    setSqlVisible(false);
                    setSuggestions(SUGGESTED_QUESTIONS.slice(0, 10));
            }}
                  style={{
                    padding: '8px 16px',
                    background: C.bgElevated,
                    border: `1px solid ${C.border}`,
                    borderRadius: 6, fontSize: 13, fontWeight: 500,
                    color: C.textSecondary, cursor: 'pointer',
                    fontFamily: FONT_BODY,
            }}>
                   ← New Query
                </button>
              ) : null}
            </div>

            {/* Query Input */}
            <div style={{ background: C.bgSurface, border: `1px solid ${C.border}`,
              borderRadius: 10, overflow: 'hidden', marginBottom: 20 }}>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12,
                padding: '14px 18px', borderBottom: `1px solid ${C.border}` }}>
                <span style={{ color: C.accent, fontFamily: FONT_MONO, fontSize: 18 }}>◈</span>
                <input
                  style={{
                    flex: 1, background: 'transparent', border: 'none', outline: 'none',
                    fontSize: 15, color: C.textPrimary, fontFamily: FONT_BODY,
                  }}
                  placeholder="Ask a question... e.g. Which region has the highest FCR rate?"
                  value={question}
                  onChange={e => setQuestion(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleAIQuery(question)}
                />
                <button
                  onClick={() => handleAIQuery(question)}
                  disabled={aiLoading || !question.trim()}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6,
                    padding: '8px 18px', background: C.accent, color: '#080b0f',
                    border: 'none', borderRadius: 6, fontSize: 13, fontWeight: 700,
                    cursor: aiLoading || !question.trim() ? 'not-allowed' : 'pointer',
                    opacity: aiLoading || !question.trim() ? 0.5 : 1,
                    fontFamily: FONT_BODY, whiteSpace: 'nowrap',
                  }}>
                  {aiLoading ? '⟳ Thinking...' : 'Analyze →'}
                </button>
              </div>

              {/* Suggestion chips */}
              {!queryResults && !aiLoading && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8,
                  padding: '14px 18px', borderBottom: `1px solid ${C.border}` }}>
                  <span style={{ fontSize: 12, color: C.textMuted,
                    alignSelf: 'center', marginRight: 4 }}>Try:</span>
                  {suggestions.map((s, i) => (
                    <button key={i}
                      onClick={() => { setQuestion(s); handleAIQuery(s); }}
                      style={{
                        padding: '5px 12px', background: C.bgElevated,
                        border: `1px solid ${C.border}`, borderRadius: 20,
                        fontSize: 12, color: C.textMuted, cursor: 'pointer',
                        fontFamily: FONT_BODY, transition: 'all 0.15s',
                      }}
                      onMouseEnter={e => {
                        (e.target as HTMLElement).style.borderColor = C.accent;
                        (e.target as HTMLElement).style.color = C.accent;
                      }}
                      onMouseLeave={e => {
                        (e.target as HTMLElement).style.borderColor = C.border;
                        (e.target as HTMLElement).style.color = C.textMuted;
                      }}>
                      {s}
                    </button>
                  ))}
                </div>
              )}

              {/* Error */}
              {queryError && (
                <div style={{ padding: '12px 18px', color: C.critical,
                  fontSize: 13, fontFamily: FONT_MONO,
                  borderBottom: `1px solid ${C.border}` }}>
                  ✕ {queryError}
                </div>
              )}

              {/* AI Narrative */}
              {narrative && (
                <div style={{ padding: '16px 18px', background: 'rgba(0,212,180,0.04)',
                  borderBottom: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em',
                    textTransform: 'uppercase', color: C.accent, marginBottom: 8 }}>
                    ◈ AI Interpretation
                  </div>
                  <div style={{ fontSize: 14, lineHeight: 1.75, color: C.textSecondary }}>
                    {narrative}
                  </div>
                </div>
              )}

              {/* Results Table */}
              {queryResults && queryResults.rows.length > 0 && (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr>
                        {queryResults.columns.map(col => (
                          <th key={col} style={{
                            padding: '10px 16px', textAlign: 'left',
                            fontSize: 11, fontWeight: 600, letterSpacing: '0.08em',
                            textTransform: 'uppercase', color: C.textMuted,
                            background: C.bgElevated,
                            borderBottom: `1px solid ${C.border}`,
                            whiteSpace: 'nowrap',
                          }}>{col.replace(/_/g,' ')}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {queryResults.rows.slice(0,25).map((row, i) => (
                        <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                          {queryResults.columns.map(col => (
                            <td key={col} style={{
                              padding: '9px 16px', color: C.textSecondary,
                              fontFamily: FONT_MONO, fontSize: 12, whiteSpace: 'nowrap',
                            }}>{formatValue(row[col], col)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {queryResults && queryResults.rows.length === 0 && (
                <div style={{ padding: 18, fontSize: 13, color: C.textMuted }}>
                  No results returned.
                </div>
              )}

              {/* SQL Inspector */}
              {generatedSQL && (
                <div style={{ borderTop: `1px solid ${C.border}` }}>
                  <button
                    onClick={() => setSqlVisible(v => !v)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8,
                      padding: '10px 18px', fontSize: 12, fontWeight: 500,
                      color: C.textMuted, background: 'none', border: 'none',
                      cursor: 'pointer', width: '100%', textAlign: 'left',
                      fontFamily: FONT_MONO,
                    }}>
                    {sqlVisible ? '▾' : '▸'} Generated SQL
                    <span style={{ marginLeft: 'auto', padding: '2px 8px',
                      background: C.bgElevated, borderRadius: 4,
                      fontSize: 11, color: C.textMuted }}>
                      inspect
                    </span>
                  </button>
                  {sqlVisible && (
                    <pre style={{
                      padding: '12px 18px', fontFamily: FONT_MONO, fontSize: 12,
                      color: C.accent, background: C.bgBase,
                      borderTop: `1px solid ${C.border}`,
                      overflowX: 'auto', whiteSpace: 'pre',
                    }}>{generatedSQL}</pre>
                  )}
                </div>
              )}

              {/* Follow-up suggestions */}
              {queryResults && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8,
                  padding: '12px 18px', borderTop: `1px solid ${C.border}` }}>
                  <span style={{ fontSize: 12, color: C.textMuted, alignSelf: 'center' }}>
                    Follow up:
                  </span>
                  {suggestions.map((s, i) => (
                    <button key={i}
                      onClick={() => { setQuestion(s); handleAIQuery(s); }}
                      style={{
                        padding: '5px 12px', background: C.bgElevated,
                        border: `1px solid ${C.border}`, borderRadius: 20,
                        fontSize: 12, color: C.textMuted, cursor: 'pointer',
                        fontFamily: FONT_BODY,
                      }}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* ════════════ DRILL REPORTS ════════════ */}
        {mode === 'drill' && (
          <>
            <div style={{ marginBottom: 24 }}>
              <div style={{ fontFamily: FONT_DISPLAY, fontSize: 22,
                fontWeight: 700, color: C.textPrimary }}>Drill Reports</div>
              <div style={{ fontSize: 13, color: C.textMuted, marginTop: 4 }}>
                Slice all KPIs by geography or channel — YTD 2025
              </div>
            </div>

            {/* Slice CTAs */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 24 }}>
              {([
                { dim: 'region',         label: '🌍 By Region' },
                { dim: 'country',        label: '🏳 By Country' },
                { dim: 'state_province', label: '📍 By State / Province' },
                { dim: 'channel_name',   label: '📡 By Channel' },
              ] as { dim: SliceDimension; label: string }[]).map(s => (
                <button key={s.dim}
                  onClick={() => setSliceDim(s.dim)}
                  style={{
                    padding: '9px 18px',
                    background: sliceDim === s.dim ? C.accentDim : C.bgElevated,
                    border: `1px solid ${sliceDim === s.dim ? C.accent : C.border}`,
                    borderRadius: 6, fontSize: 13, fontWeight: 500,
                    color: sliceDim === s.dim ? C.accent : C.textSecondary,
                    cursor: 'pointer', fontFamily: FONT_BODY, transition: 'all 0.15s',
                  }}>
                  {s.label}
                </button>
              ))}
            </div>

            {/* Drill Table */}
            {drillData.length > 0 && (
              <>
                <div style={{ background: C.bgSurface, border: `1px solid ${C.border}`,
                  borderRadius: 8, overflow: 'hidden', marginBottom: 16 }}>
                  <div style={{ padding: '16px 20px', borderBottom: `1px solid ${C.border}` }}>
                    <div style={{ fontFamily: FONT_DISPLAY, fontSize: 15,
                      fontWeight: 600, color: C.textPrimary }}>
                      Full Scorecard — {sliceDim.replace(/_/g,' ')}
                    </div>
                    <div style={{ fontSize: 12, color: C.textMuted, marginTop: 2 }}>
                      All core KPIs · YTD 2025 · Sorted by contact volume
                    </div>
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr>
                          {['Dimension','Volume','FCR %','CSAT','AHT','SLA %',
                            'Abandon %','Occupancy %','Cost/Contact','QA','NPS'].map(h => (
                            <th key={h} style={{
                              padding: '10px 14px', textAlign: 'left',
                              fontSize: 11, fontWeight: 600, letterSpacing: '0.08em',
                              textTransform: 'uppercase', color: C.textMuted,
                              background: C.bgElevated, borderBottom: `1px solid ${C.border}`,
                              whiteSpace: 'nowrap',
                            }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {drillData.map((row, i) => (
                          <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                            <td style={{ padding: '9px 14px', color: C.textPrimary,
                              fontWeight: 600, fontSize: 13 }}>{row.dimension}</td>
                            <td style={{ padding: '9px 14px', color: C.textSecondary,
                              fontFamily: FONT_MONO }}>{Number(row.volume).toLocaleString()}</td>
                            <td style={{ padding: '9px 14px' }}>
                              <StatusBadge value={Number(row.fcr)}
                                thresholds={{ good: 80, warning: 70 }} />
                            </td>
                            <td style={{ padding: '9px 14px', color: C.textSecondary,
                              fontFamily: FONT_MONO }}>{row.csat}</td>
                            <td style={{ padding: '9px 14px', color: C.textSecondary,
                              fontFamily: FONT_MONO }}>
                              {Math.floor(row.aht_sec/60)}m {Math.round(row.aht_sec%60)}s
                            </td>
                            <td style={{ padding: '9px 14px' }}>
                              <StatusBadge value={Number(row.sla)}
                                thresholds={{ good: 85, warning: 75 }} />
                            </td>
                            <td style={{ padding: '9px 14px' }}>
                              <StatusBadge value={Number(row.abandonment)}
                                thresholds={{ good: 5, warning: 8 }} lowerIsBetter />
                            </td>
                            <td style={{ padding: '9px 14px', color: C.textSecondary,
                              fontFamily: FONT_MONO }}>{row.occupancy}%</td>
                            <td style={{ padding: '9px 14px', color: C.textSecondary,
                              fontFamily: FONT_MONO }}>${row.cost}</td>
                            <td style={{ padding: '9px 14px', color: C.textSecondary,
                              fontFamily: FONT_MONO }}>{row.qa}</td>
                            <td style={{ padding: '9px 14px', color: C.textSecondary,
                              fontFamily: FONT_MONO }}>{row.nps}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Drill Charts */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <div style={{ background: C.bgSurface, border: `1px solid ${C.border}`,
                    borderRadius: 8, padding: 20 }}>
                    <div style={{ fontFamily: FONT_DISPLAY, fontSize: 15,
                      fontWeight: 600, color: C.textPrimary, marginBottom: 4 }}>
                      FCR by {sliceDim.replace(/_/g,' ')}
                    </div>
                    <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 16 }}>
                      First Contact Resolution %
                    </div>
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={drillData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                        <XAxis dataKey="dimension"
                          tick={{ fontSize: 11, fill: C.textSecondary, fontFamily: FONT_MONO }} />
                        <YAxis tick={{ fontSize: 11, fill: C.textSecondary, fontFamily: FONT_MONO }}
                          domain={[60,90]} />
                        <Tooltip content={<CustomTooltip />} />
                        <Bar dataKey="fcr" fill={C.accent} radius={[4,4,0,0]} name="FCR %" opacity={0.85} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div style={{ background: C.bgSurface, border: `1px solid ${C.border}`,
                    borderRadius: 8, padding: 20 }}>
                    <div style={{ fontFamily: FONT_DISPLAY, fontSize: 15,
                      fontWeight: 600, color: C.textPrimary, marginBottom: 4 }}>
                      Cost per Contact by {sliceDim.replace(/_/g,' ')}
                    </div>
                    <div style={{ fontSize: 12, color: C.textMuted, marginBottom: 16 }}>
                      Average USD per interaction
                    </div>
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={drillData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" />
                        <XAxis dataKey="dimension"
                          tick={{ fontSize: 11, fill: C.textSecondary, fontFamily: FONT_MONO }} />
                        <YAxis tick={{ fontSize: 11, fill: C.textSecondary, fontFamily: FONT_MONO }} />
                        <Tooltip content={<CustomTooltip />} />
                        <Bar dataKey="cost" fill={C.warning} radius={[4,4,0,0]} name="Cost $" opacity={0.85} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}