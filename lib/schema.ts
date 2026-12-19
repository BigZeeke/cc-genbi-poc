// ════════════════════════════════════════════════════════════
//  SEMANTIC LAYER — Metric Catalog + Schema Context
//  This is what gets injected into the Claude system prompt.
//  It's the difference between 20% SQL accuracy and 95%.
// ════════════════════════════════════════════════════════════

export const METRIC_CATALOG = {
  aht: {
    label: 'Average Handle Time',
    unit: 'seconds',
    formula: 'AVG(talk_time_sec + hold_time_sec + acw_time_sec)',
    benchmark: { good: 240, warning: 360, critical: 480 },
    description: 'Total time agent spends on a contact including talk, hold, and after-call work',
  },
  fcr: {
    label: 'First Contact Resolution',
    unit: 'percent',
    formula: 'ROUND(100.0 * SUM(fcr_flag) / COUNT(*), 1)',
    benchmark: { good: 80, warning: 70, critical: 60 },
    description: 'Percentage of contacts resolved without a follow-up contact',
  },
  csat: {
    label: 'Customer Satisfaction Score',
    unit: '1-5 scale',
    formula: 'ROUND(AVG(csat_score), 2)',
    benchmark: { good: 4.2, warning: 3.8, critical: 3.5 },
    description: 'Average customer satisfaction rating from post-interaction surveys',
  },
  nps: {
    label: 'Net Promoter Score',
    unit: '-100 to 100',
    formula:
      'ROUND(100.0 * (SUM(CASE WHEN nps_score >= 9 THEN 1 ELSE 0 END) - SUM(CASE WHEN nps_score <= 6 THEN 1 ELSE 0 END)) / COUNT(nps_score), 1)',
    // Bain's scale: above 0 is good, above 20 is favorable.
    // https://www.qualtrics.com/uk/experience-management/customer/good-net-promoter-score/
    // Our colors: green at 20 or more, amber from 0 to 19.9, red below 0.
    benchmark: { good: 20, warning: 0, critical: 0 },
    description:
      'Percentage of promoters (ratings 9-10) minus percentage of detractors (ratings 0-6) among rated contacts; contacts with no rating are excluded',
  },
  ces: {
    label: 'Customer Effort Score',
    unit: '1-7 scale',
    formula: 'ROUND(AVG(ces_score), 2)',
    benchmark: { good: 5.5, warning: 4.5, critical: 3.5 },
    description: 'How easy it was for customer to resolve their issue; higher is better',
  },
  abandonment: {
    label: 'Abandonment Rate',
    unit: 'percent',
    formula: 'ROUND(100.0 * SUM(abandoned_flag) / COUNT(*), 1)',
    benchmark: { good: 5, warning: 8, critical: 12 },
    description: 'Percentage of contacts where customer disconnected before reaching an agent',
  },
  sla: {
    label: 'Service Level',
    unit: 'percent',
    formula: 'ROUND(100.0 * SUM(sla_met_flag) / COUNT(*), 1)',
    benchmark: { good: 85, warning: 75, critical: 65 },
    description: 'Percentage of contacts answered within the target window (30 seconds for voice)',
  },
  occupancy: {
    label: 'Agent Occupancy Rate',
    unit: 'percent',
    formula: 'ROUND(AVG(occupancy_pct), 1)',
    benchmark: { good: 85, warning: 90, critical: 95 },
    description: 'Percentage of logged-in time agents spend handling contacts; >90% risks burnout',
  },
  adherence: {
    label: 'Schedule Adherence',
    unit: 'percent',
    formula: 'ROUND(AVG(adherence_pct), 1)',
    benchmark: { good: 95, warning: 90, critical: 85 },
    description: 'How closely agents follow their scheduled shifts',
  },
  transfer_rate: {
    label: 'Transfer Rate',
    unit: 'percent',
    formula: 'ROUND(100.0 * SUM(transferred_flag) / COUNT(*), 1)',
    benchmark: { good: 8, warning: 12, critical: 18 },
    description: 'Percentage of contacts transferred to another agent or department',
  },
  cost_per_contact: {
    label: 'Cost Per Contact',
    unit: 'USD',
    formula: 'ROUND(AVG(cost_usd), 2)',
    benchmark: { good: 4.0, warning: 6.0, critical: 8.0 },
    description: 'Average fully-loaded cost per customer interaction',
  },
  qa_score: {
    label: 'QA Score',
    unit: 'percent',
    formula: 'ROUND(AVG(qa_score), 1)',
    benchmark: { good: 90, warning: 82, critical: 75 },
    description: 'Quality assurance evaluation score covering accuracy, compliance, and soft skills',
  },
  sentiment: {
    label: 'Sentiment Score',
    unit: '-1 to 1',
    formula: 'ROUND(AVG(sentiment_score), 3)',
    benchmark: { good: 0.4, warning: 0.2, critical: 0.0 },
    description: 'AI-analyzed customer sentiment from interaction; 1 = very positive, -1 = very negative',
  },
  repeat_contact: {
    label: 'Repeat Contact Rate',
    unit: 'percent',
    formula: 'ROUND(100.0 * SUM(repeat_contact) / COUNT(*), 1)',
    benchmark: { good: 10, warning: 18, critical: 25 },
    description: 'Percentage of customers who contacted again within 7 days for the same issue',
  },
  volume: {
    label: 'Total Contacts',
    unit: 'count',
    formula: 'COUNT(*)',
    benchmark: null,
    description: 'Total number of customer interactions in the period',
  },
};

export const SCHEMA_CONTEXT = `
You are an expert contact center analytics SQL assistant.
You generate SQLite SQL queries against a contact center data mart.

DATABASE SCHEMA:
===============

TABLE: fact_interactions (grain = one customer contact)
  interaction_id   INTEGER PRIMARY KEY
  date_key         INTEGER (FK to dim_date, format YYYYMMDD)
  geo_key          INTEGER (FK to dim_geography)
  agent_key        INTEGER (FK to dim_agent)
  channel_key      INTEGER (FK to dim_channel)
  queue_key        INTEGER (FK to dim_queue)
  talk_time_sec    INTEGER  -- seconds agent spoke with customer
  hold_time_sec    INTEGER  -- seconds customer was on hold
  acw_time_sec     INTEGER  -- after-call work time in seconds
  wait_time_sec    INTEGER  -- seconds customer waited in queue
  aht_sec          INTEGER  -- total handle time = talk + hold + acw
  fcr_flag         INTEGER  -- 1 if resolved on first contact, 0 if not
  transferred_flag INTEGER  -- 1 if call was transferred
  escalated_flag   INTEGER  -- 1 if escalated to higher tier
  abandoned_flag   INTEGER  -- 1 if customer hung up before reaching agent
  repeat_contact   INTEGER  -- 1 if customer called again within 7 days
  csat_score       REAL     -- customer satisfaction 1.0-5.0 (NULL if abandoned)
  nps_score        INTEGER  -- likelihood-to-recommend rating 0-10 (NULL if abandoned); NOT an NPS value, see the nps metric
  ces_score        REAL     -- customer effort score 1.0-7.0 (NULL if abandoned)
  qa_score         REAL     -- quality assurance score 0-100
  sentiment_score  REAL     -- AI sentiment -1.0 to 1.0
  cost_usd         REAL     -- fully-loaded cost per contact in USD
  sla_met_flag     INTEGER  -- 1 if answered within SLA window
  occupancy_pct    REAL     -- agent occupancy % during this interval
  adherence_pct    REAL     -- agent schedule adherence %

TABLE: dim_geography
  geo_key          INTEGER PRIMARY KEY
  country          TEXT  -- e.g. 'United States', 'Philippines', 'Germany'
  region           TEXT  -- 'North America', 'EMEA', 'APAC', 'LATAM'
  state_province   TEXT  -- e.g. 'Arizona', 'Karnataka', 'Bavaria'
  city             TEXT
  site_name        TEXT  -- e.g. 'PHX-01', 'MNL-01'
  timezone         TEXT
  language         TEXT

TABLE: dim_agent
  agent_key        INTEGER PRIMARY KEY
  agent_id         TEXT  -- e.g. 'AGT-0001'
  agent_name       TEXT
  team             TEXT  -- 'Team A', 'Team B', 'Team C'
  supervisor       TEXT
  tenure_band      TEXT  -- 'New(<6mo)', 'Developing(6-18mo)', 'Experienced(18mo+)'
  skill_level      TEXT  -- 'L1', 'L2', 'L3'
  geo_key          INTEGER

TABLE: dim_channel
  channel_key      INTEGER PRIMARY KEY
  channel_name     TEXT  -- 'Voice', 'Chat', 'Email', 'SMS', 'Social'
  channel_type     TEXT  -- 'Inbound', 'Outbound', 'Async'

TABLE: dim_date
  date_key         INTEGER PRIMARY KEY  -- YYYYMMDD format
  full_date        TEXT  -- 'YYYY-MM-DD'
  year             INTEGER
  quarter          INTEGER  -- 1-4
  month            INTEGER  -- 1-12
  month_name       TEXT  -- 'January' etc
  week             INTEGER
  day_of_week      INTEGER  -- 0=Sunday, 6=Saturday
  day_name         TEXT
  is_weekend       INTEGER  -- 1 if Saturday or Sunday

TABLE: dim_queue
  queue_key        INTEGER PRIMARY KEY
  queue_name       TEXT  -- 'General Support', 'Technical Support', 'Billing & Payments', 'Escalations', 'Sales', 'Retention'
  skill_group      TEXT  -- 'Tier 1', 'Tier 2', 'Tier 3', 'Sales'
  priority_tier    INTEGER

VIEW: v_kpi_by_geo_date (pre-aggregated daily KPIs by geography and channel)
  full_date, year, month, month_name, quarter
  country, region, state_province, site_name, channel_name
  total_contacts, avg_aht_sec, avg_wait_sec, avg_hold_sec, avg_acw_sec
  fcr_pct, sla_pct, abandonment_pct, transfer_pct, escalation_pct
  avg_csat, nps, avg_ces, avg_qa, avg_sentiment
  avg_occupancy, avg_adherence, total_cost_usd, cost_per_contact

DATE RANGE: 2024-01-01 to 2025-12-31
The data ends on 2025-12-31. Treat "this year", "latest" and "current" as 2025 (year = 2025), and "last year" as 2024, not the real calendar date.

METRIC DEFINITIONS:
${Object.entries(METRIC_CATALOG).map(([k,v]) => `- ${v.label} (${k}, ${v.unit}): ${v.description}. Formula: ${v.formula}`).join('\n')}

SQL RULES:
1. Always return SQLite-compatible SQL only — no markdown, no explanation, just the SQL query
2. Use fact_interactions (joined to the dimensions) whenever you combine days, sites, regions, or channels. Never average, sum, or re-aggregate columns of v_kpi_by_geo_date, because they are already rounded averages. Use the view only to read a single row's own values.
3. Always LIMIT results to 50 rows maximum unless the user specifies otherwise
4. Compute each metric with its formula from METRIC DEFINITIONS, applied to fact_interactions columns
5. When filtering by region use: 'North America', 'EMEA', 'APAC', 'LATAM'
6. Use full_date for date filtering, not date_key
7. Round all decimal results to 1-2 decimal places
8. Never use DROP, DELETE, UPDATE, INSERT, or any DDL/DML — SELECT only
9. When ranking or filtering on a metric (ORDER BY, HAVING, WHERE), use the unrounded value and round only in the SELECT list
`;

export const SUGGESTED_QUESTIONS = [
  'Which region has the highest FCR rate this year?',
  'Show me AHT trends by month for 2025',
  'Compare CSAT scores across all channels',
  'Which sites have abandonment rates above 8%?',
  'What is the cost per contact by country?',
  'Show agent occupancy by region for Q4 2025',
  'Which queue has the lowest SLA compliance?',
  'Compare NPS scores between APAC and EMEA',
  'What are the top 5 sites by total contact volume?',
  'Show quarterly sentiment trends by channel type',
  'Which agent tenure band has the best QA scores?',
  'What is the escalation rate by skill group?',
];
