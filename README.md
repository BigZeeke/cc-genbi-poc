# CC GenBI — Contact Center Intelligence Platform

> **Live Demo → [cc-genbi-poc.vercel.app](https://cc-genbi-poc.vercel.app)**

A generative BI platform for global contact center analytics. Ask questions in plain English, get AI-interpreted results, and drill into 20+ KPIs across 16 sites and 4 regions — all powered by a self-contained SQLite data mart running in the browser.

---

## What It Does

### Command Dashboard

Real-time KPI scorecards across all 20+ contact center metrics with color-coded benchmark indicators. Four pre-built charts track FCR & SLA trends, CSAT by region, AHT over time, and FCR by region.

### AI Analyst

Natural language interface powered by Claude. Type any question about your contact center data — the system generates SQLite SQL, executes it against the data mart, renders the results, and provides an AI-written executive interpretation benchmarked against industry standards.

**Example questions:**

- _Which region has the highest FCR rate this year?_
- _Show me AHT trends by month for 2025_
- _Compare CSAT scores across all channels_
- _Which sites have abandonment rates above 10%?_
- _What is the cost per contact by country?_

### Drill Reports

One-click scorecards sliced by Region, Country, State/Province, or Channel. Every slice renders a full KPI table with status badges and two comparison charts.

---

## Metrics Covered

| Category       | Metrics                                                                    |
| -------------- | -------------------------------------------------------------------------- |
| **Efficiency** | AHT, ACW, ASA, Hold Time, Occupancy Rate                                   |
| **Quality**    | FCR, Transfer Rate, Escalation Rate, QA Score, Repeat Contact Rate         |
| **Customer**   | CSAT, NPS, CES, Sentiment Score, Abandonment Rate                          |
| **Operations** | Service Level (SLA %), Contact Volume, Cost per Contact, Agent Utilization |
| **Workforce**  | Schedule Adherence, Shrinkage, Agent Tenure Distribution                   |

---

## Architecture

┌─────────────────────────────────────────────────────┐
│ Next.js 14 App Router · Vercel Edge Network │
├─────────────────┬───────────────────────────────────┤
│ sql.js (WASM) │ Claude API (server-side route) │
│ SQLite in │ · NL-to-SQL generation │
│ browser │ · Benchmark-aware narrative │
│ │ · Context-aware suggestions │
├─────────────────┴───────────────────────────────────┤
│ cc_mart.db — Star Schema Data Mart │
│ 116K interactions · 729 days · 16 global sites │
│ │
│ fact_interactions → dim_geography │
│ → dim_agent │
│ → dim_channel │
│ → dim_date │
│ → dim_queue │
│ │
│ v_kpi_by_geo_date (pre-aggregated KPI view) │
└─────────────────────────────────────────────────────┘

### GenBI Design Decisions

**Semantic Layer** — A metric catalog with 15 KPI definitions, benchmark thresholds, and 10 few-shot SQL examples is injected into the Claude system prompt. This is what separates accurate SQL generation from hallucination — raw schema prompting yields ~20% accuracy; semantic layer prompting yields ~95%.

**SQL Transparency** — Every AI-generated query is inspectable via the "Generated SQL" panel. Trust is built by showing the work.

**Benchmark-Aware Narrative** — The AI interpretation layer includes industry benchmarks (FCR ≥80%, CSAT ≥4.2/5, AHT ≤240s, etc.) so insights reference standards, not just numbers.

**Self-Contained Data Mart** — The entire SQLite database ships as a static asset and runs in the browser via WebAssembly. Zero database hosting required.

---

## Data Mart

Synthetic data covering 2 years (2024–2025) across 16 global contact center sites in 4 regions:

| Region        | Sites                                                       |
| ------------- | ----------------------------------------------------------- |
| North America | Phoenix, Austin, Atlanta, Los Angeles, Toronto, Guadalajara |
| EMEA          | London, Munich, Paris, Johannesburg                         |
| APAC          | Manila, Bangalore, Sydney, Tokyo                            |
| LATAM         | São Paulo, Bogotá                                           |

Each site has a performance profile that drives regional variation in AHT, FCR, CSAT, and cost — making the data analytically interesting rather than flat.

---

## Stack

| Layer      | Technology                         |
| ---------- | ---------------------------------- |
| Framework  | Next.js 14 (App Router)            |
| Deployment | Vercel                             |
| Database   | SQLite via sql.js (WebAssembly)    |
| AI         | Anthropic Claude (claude-sonnet-4) |
| Charts     | Recharts                           |
| Styling    | Inline styles + CSS variables      |
| Language   | TypeScript                         |

---

## Local Development

```bash
# Clone
git clone https://github.com/BigZeeke/cc-genbi-poc.git
cd cc-genbi-poc

# Install
npm install

# Environment
echo "ANTHROPIC_API_KEY=your_key_here" > .env.local

# Seed the database (first time only)
node seed.mjs

# Run
npm run dev
```

---

## About

Built as a portfolio demonstration of generative BI architecture combining enterprise contact center domain expertise with modern AI-powered analytics engineering.

**Author:** Steve Lopez  
**Portfolio:** [github.com/BigZeeke](https://github.com/BigZeeke)  
**LinkedIn:** [linkedin.com/in/stevelopezenterprise](https://linkedin.com/in/stevelopezenterprise)
