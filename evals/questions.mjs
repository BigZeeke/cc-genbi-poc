// The 22 accuracy questions with hand-written SQL. Run by evals/score-accuracy.mjs.
// "This year" and "latest" mean 2025, "last year" means 2024 (see lib/schema.ts).
//
// Fields: ordered   - row order matters (rankings, trends)
//         rank      - "which is highest/lowest": the SQL returns the top row (ordered by the
//                     unrounded value, never the rounded one), and a longer
//                     ranked list is accepted when its first row is that row
//         ahtUnit   - index of the AHT column, for questions that don't state a unit;
//                     the generated answer may give it in minutes
//         alternativeSql - other accepted versions of expectedSql (a different way to label
//                     the period); the question passes if any one version matches
//         knownAnswer - the rows the hand-written SQL must return (extras only)

const FACT_DATE = 'fact_interactions f JOIN dim_date d ON f.date_key = d.date_key';
const FACT_GEO = 'fact_interactions f JOIN dim_geography g ON f.geo_key = g.geo_key';
const FACT_GEO_DATE = `${FACT_GEO} JOIN dim_date d ON f.date_key = d.date_key`;
const FACT_CHANNEL_DATE = `${FACT_DATE} JOIN dim_channel c ON f.channel_key = c.channel_key`;

const FCR = 'ROUND(100.0 * SUM(f.fcr_flag) / COUNT(*), 1)';
const NPS = 'ROUND(100.0 * (SUM(CASE WHEN f.nps_score >= 9 THEN 1 ELSE 0 END) - SUM(CASE WHEN f.nps_score <= 6 THEN 1 ELSE 0 END)) / COUNT(f.nps_score), 1)';
const ABANDONMENT = 'ROUND(100.0 * SUM(f.abandoned_flag) / COUNT(*), 1)';
const AHT = 'ROUND(AVG(f.talk_time_sec + f.hold_time_sec + f.acw_time_sec), 1)';

export const QUESTIONS = [
  {
    id: 'S01', source: 'sample', rank: true,
    question: 'Which region has the highest FCR rate this year?',
    expectedSql: `SELECT g.region, ${FCR} AS fcr_pct FROM ${FACT_GEO_DATE} WHERE d.year = 2025 GROUP BY g.region ORDER BY SUM(f.fcr_flag) * 1.0 / COUNT(*) DESC LIMIT 1`,
  },
  {
    id: 'S02', source: 'sample', ordered: true, ahtUnit: 1,
    question: 'Show me AHT trends by month for 2025',
    note: 'The month may be a number, a name or YYYY-MM, in month order.',
    expectedSql: `SELECT d.month, ${AHT} AS aht_sec FROM ${FACT_DATE} WHERE d.year = 2025 GROUP BY d.month ORDER BY d.month`,
    alternativeSql: [
      `SELECT d.month_name, ${AHT} AS aht_sec FROM ${FACT_DATE} WHERE d.year = 2025 GROUP BY d.month, d.month_name ORDER BY d.month`,
      `SELECT strftime('%Y-%m', d.full_date) AS month, ${AHT} AS aht_sec FROM ${FACT_DATE} WHERE d.year = 2025 GROUP BY strftime('%Y-%m', d.full_date) ORDER BY 1`,
    ],
  },
  {
    id: 'S03', source: 'sample',
    question: 'Compare CSAT scores across all channels',
    note: 'All time. The Voice channel has two dim_channel rows with the same name, so group by name to get five rows.',
    expectedSql: 'SELECT c.channel_name, ROUND(AVG(f.csat_score), 2) AS csat FROM fact_interactions f JOIN dim_channel c ON f.channel_key = c.channel_key GROUP BY c.channel_name',
  },
  {
    id: 'S04', source: 'sample',
    question: 'Which sites have abandonment rates above 8%?',
    note: 'All time. Seven sites are above 8%; none is above 10%.',
    expectedSql: `SELECT g.site_name, ${ABANDONMENT} AS abandonment_pct FROM ${FACT_GEO} GROUP BY g.site_name HAVING 100.0 * SUM(f.abandoned_flag) / COUNT(*) > 8`,
  },
  {
    id: 'S05', source: 'sample',
    question: 'What is the cost per contact by country?',
    note: 'All time.',
    expectedSql: `SELECT g.country, ROUND(AVG(f.cost_usd), 2) AS cost_per_contact FROM ${FACT_GEO} GROUP BY g.country`,
  },
  {
    id: 'S06', source: 'sample',
    question: 'Show agent occupancy by region for Q4 2025',
    expectedSql: `SELECT g.region, ROUND(AVG(f.occupancy_pct), 1) AS occupancy FROM ${FACT_GEO_DATE} WHERE d.year = 2025 AND d.quarter = 4 GROUP BY g.region`,
  },
  {
    id: 'S07', source: 'sample', rank: true,
    question: 'Which queue has the lowest SLA compliance?',
    note: 'All time.',
    expectedSql: 'SELECT q.queue_name, ROUND(100.0 * SUM(f.sla_met_flag) / COUNT(*), 1) AS sla_pct FROM fact_interactions f JOIN dim_queue q ON f.queue_key = q.queue_key GROUP BY q.queue_name ORDER BY SUM(f.sla_met_flag) * 1.0 / COUNT(*) ASC LIMIT 1',
  },
  {
    id: 'S08', source: 'sample',
    question: 'Compare NPS scores between APAC and EMEA',
    note: 'All time.',
    expectedSql: `SELECT g.region, ${NPS} AS nps FROM ${FACT_GEO} WHERE g.region IN ('APAC', 'EMEA') GROUP BY g.region`,
  },
  {
    id: 'S09', source: 'sample', ordered: true,
    question: 'What are the top 5 sites by total contact volume?',
    note: 'All time.',
    expectedSql: `SELECT g.site_name, COUNT(*) AS contacts FROM ${FACT_GEO} GROUP BY g.site_name ORDER BY contacts DESC LIMIT 5`,
  },
  {
    id: 'S10', source: 'sample',
    question: 'Show quarterly sentiment trends by channel type',
    note: 'Channel type by quarter across 2024-2025 (24 rows). The period may be year and quarter columns, or a label such as 2024-Q1, 2024 Q1 or Q1 2024. A by-month answer has 72 rows and will not match.',
    expectedSql: `SELECT d.year, d.quarter, c.channel_type, ROUND(AVG(f.sentiment_score), 3) AS sentiment FROM ${FACT_DATE} JOIN dim_channel c ON f.channel_key = c.channel_key GROUP BY d.year, d.quarter, c.channel_type`,
    alternativeSql: [
      `SELECT d.year || '-Q' || d.quarter AS period, c.channel_type, ROUND(AVG(f.sentiment_score), 3) AS sentiment FROM ${FACT_DATE} JOIN dim_channel c ON f.channel_key = c.channel_key GROUP BY d.year, d.quarter, c.channel_type`,
      `SELECT d.year || ' Q' || d.quarter AS period, c.channel_type, ROUND(AVG(f.sentiment_score), 3) AS sentiment FROM ${FACT_DATE} JOIN dim_channel c ON f.channel_key = c.channel_key GROUP BY d.year, d.quarter, c.channel_type`,
      `SELECT 'Q' || d.quarter || ' ' || d.year AS period, c.channel_type, ROUND(AVG(f.sentiment_score), 3) AS sentiment FROM ${FACT_DATE} JOIN dim_channel c ON f.channel_key = c.channel_key GROUP BY d.year, d.quarter, c.channel_type`,
    ],
  },
  {
    id: 'S11', source: 'sample', rank: true,
    question: 'Which agent tenure band has the best QA scores?',
    note: 'All time.',
    expectedSql: 'SELECT a.tenure_band, ROUND(AVG(f.qa_score), 1) AS qa FROM fact_interactions f JOIN dim_agent a ON f.agent_key = a.agent_key GROUP BY a.tenure_band ORDER BY AVG(f.qa_score) DESC LIMIT 1',
  },
  {
    id: 'S12', source: 'sample',
    question: 'What is the escalation rate by skill group?',
    note: 'All time.',
    expectedSql: 'SELECT q.skill_group, ROUND(100.0 * SUM(f.escalated_flag) / COUNT(*), 1) AS escalation_pct FROM fact_interactions f JOIN dim_queue q ON f.queue_key = q.queue_key GROUP BY q.skill_group',
  },
  {
    id: 'X01', source: 'extra',
    question: 'How many contacts did we handle this year?',
    expectedSql: `SELECT COUNT(*) AS contacts FROM ${FACT_DATE} WHERE d.year = 2025`,
    knownAnswer: [[58051]],
  },
  {
    id: 'X02', source: 'extra',
    question: 'What is our overall NPS this year?',
    expectedSql: `SELECT ${NPS} AS nps FROM ${FACT_DATE} WHERE d.year = 2025`,
    knownAnswer: [[11.2]],
  },
  {
    id: 'X03', source: 'extra',
    question: 'What is our overall first contact resolution rate this year?',
    expectedSql: `SELECT ${FCR} AS fcr_pct FROM ${FACT_DATE} WHERE d.year = 2025`,
    knownAnswer: [[76.2]],
  },
  {
    id: 'X04', source: 'extra',
    question: 'What was the FCR rate between 2025-03-01 and 2025-05-31?',
    expectedSql: `SELECT ${FCR} AS fcr_pct FROM ${FACT_DATE} WHERE d.full_date BETWEEN '2025-03-01' AND '2025-05-31'`,
    knownAnswer: [[76]],
  },
  {
    id: 'X05', source: 'extra',
    question: 'What was the NPS by channel from 2024-07-01 to 2024-09-30?',
    expectedSql: `SELECT c.channel_name, ${NPS} AS nps FROM ${FACT_CHANNEL_DATE} WHERE d.full_date BETWEEN '2024-07-01' AND '2024-09-30' GROUP BY c.channel_name`,
    knownAnswer: [["Chat", 11.9], ["Email", 7.8], ["SMS", 13.1], ["Social", 13.7], ["Voice", 11.9]],
  },
  {
    id: 'X06', source: 'extra', ahtUnit: 0,
    question: 'What is the average handle time this year?',
    expectedSql: `SELECT ${AHT} AS aht_sec FROM ${FACT_DATE} WHERE d.year = 2025`,
    knownAnswer: [[416.5]],
  },
  {
    id: 'X07', source: 'extra',
    question: 'What is the abandonment rate for the Voice channel this year?',
    expectedSql: `SELECT ${ABANDONMENT} AS abandonment_pct FROM ${FACT_CHANNEL_DATE} WHERE d.year = 2025 AND c.channel_name = 'Voice'`,
    knownAnswer: [[8.2]],
  },
  {
    id: 'X08', source: 'extra',
    question: 'How many contacts did we have in the latest month?',
    note: 'The latest month is December 2025.',
    expectedSql: `SELECT COUNT(*) AS contacts FROM ${FACT_DATE} WHERE d.year = 2025 AND d.month = 12`,
    knownAnswer: [[4984]],
  },
  {
    id: 'X09', source: 'extra', rank: true,
    question: 'Which country had the most contacts this year?',
    expectedSql: `SELECT g.country, COUNT(*) AS contacts FROM ${FACT_GEO_DATE} WHERE d.year = 2025 GROUP BY g.country ORDER BY contacts DESC LIMIT 1`,
    knownAnswer: [["United States", 14468]],
  },
  {
    id: 'X10', source: 'extra',
    question: 'What was the average QA score in the Escalations queue last year?',
    note: 'Last year is 2024.',
    expectedSql: 'SELECT ROUND(AVG(f.qa_score), 1) AS qa FROM fact_interactions f JOIN dim_date d ON f.date_key = d.date_key JOIN dim_queue q ON f.queue_key = q.queue_key WHERE d.year = 2024 AND q.queue_name = \'Escalations\'',
    knownAnswer: [[82.1]],
  },
];
