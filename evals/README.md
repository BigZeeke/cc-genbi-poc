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

## Run it

1. Check the hand-written SQL (no AI involved): `node evals/score-accuracy.mjs --check-expected`
2. Open the Vercel preview, open the browser console, and paste `browser-snippet.js`. It makes 22
   calls, one at a time. The limit is 30 an hour, so make no other AI calls in that hour and do not
   run it twice. If it hits the limit it stops and saves what it has. The console shows the count
   and any response that was not 200.
3. Move the downloaded `generated.json` here and run `node evals/score-accuracy.mjs evals/generated.json`.

`generated.json` is a run result, so do not commit it.

When you change a question, change it in `questions.mjs` and in the `QUESTIONS` list at the top of
`browser-snippet.js`. A test fails until they match.

## How answers are compared

- **Numbers** are compared at the lower precision of the two: 77.9 matches 77.87, not 77.8. A whole
  number next to a decimal is compared at one decimal.
- **Columns:** the generated SQL may return extra columns, but each expected column must match one
  generated column on every row. Values that appear in the wrong rows do not count.
- **Rows** can be in any order, except where a question needs an order (rankings, trends).
- **Highest or lowest** questions pass with the top row alone, or a ranked list with the right row first.
- **AHT** may be in seconds or minutes, only for the questions that do not say.
- Generated SQL runs on a read-only database connection, one statement at a time.

## Results

Accuracy: not run yet.

| Date | Model | Settings (`lib/ai-settings.ts`) | Score |
|---|---|---|---|
| not run yet | | | |
