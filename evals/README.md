# AI accuracy check

Measures how often the AI Analyst writes SQL that gives the same answer as hand-written SQL.
It has 22 questions: the 12 sample questions from `lib/schema.ts` and 10 extra ones with known
answers (NPS, FCR, "this year", "last year", "latest", and date ranges). It needs no API key on
your machine.

| File | What it is |
|---|---|
| `questions.mjs` | The 22 questions and the hand-written SQL. Extras also hold the known answer. |
| `browser-snippet.js` | Paste into the console of the Vercel preview. Asks all 22 questions in `sql` mode and downloads `generated.json`. |
| `score-accuracy.mjs` | Runs both sets of SQL on `public/cc_mart.db` and prints a score. |
| `score-lib.mjs` | The comparison rules. |
| `results/` | Saved `generated.json` files from preview runs, named `<date>-<model>.json`. |

## Run it

1. Check the hand-written SQL (no AI involved): `node evals/score-accuracy.mjs --check-expected`
2. Open the Vercel preview, open the browser console, and paste `browser-snippet.js`. It makes 22
   calls, one at a time. The limit is 30 an hour, so make no other AI calls in that hour and do not
   run it twice. If it hits the limit it stops and saves what it has. The console shows the count
   and any response that was not 200.
   If no file appears, right-click in the Console and choose "Save as" to save the output.
3. Save the file as `evals/results/<date>-<model>.json` and run
   `node evals/score-accuracy.mjs evals/results/<date>-<model>.json`.

When you change a question, change it in `questions.mjs` and in the `QUESTIONS` list at the top of
`browser-snippet.js`. A test fails until they match.

## How answers are compared

- **Numbers** are compared at the lower precision of the two columns: 77.9 matches 77.87, not 77.8.
  Precision is set per column (the most decimals any value in it has), because SQLite drops trailing
  zeros: 0.150 arrives as 0.15 and must not be paired with 0.146. A whole number next to a decimal is
  compared at one decimal.
- **Columns:** the generated SQL may return extra columns, but each expected column must match one
  generated column on every row. Values that appear in the wrong rows do not count.
- **Rows** can be in any order, except where a question needs an order (rankings, trends).
- **Periods** are checked as well as values. A question can list several accepted SQL versions
  (`alternativeSql`) and passes if any one matches: S02 accepts the month as a number, a name or
  YYYY-MM, and S10 accepts year and quarter columns or a label like 2024-Q1, 2024 Q1 or Q1 2024.
- **Highest or lowest** questions pass with the top row alone, or a ranked list with the right row first.
- **AHT** may be in seconds or minutes, only for the questions that do not say.
- Generated SQL runs on a read-only database connection, one statement at a time.

## Results

| Date | Model | Settings (`lib/ai-settings.ts`, sql mode) | Score |
|---|---|---|---|
| 2026-12-19 | `claude-sonnet-5-5` | adaptive thinking, `medium` effort, `max_tokens` 4096 | **22/22** (12/12 sample, 10/10 extra) |

Repeat the scoring: `node evals/score-accuracy.mjs evals/results/2026-12-19-claude-sonnet-5-5.json`

The first run printed 21/22 because of a rounding bug in the scorer, and the same saved SQL scores 22/22 after the fix.
