<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Project overview

cc-genbi-poc is a proof of concept for natural-language business intelligence on contact-center data.

- The browser loads a pre-seeded SQLite file (`public/cc_mart.db`) with `sql.js` (`lib/db.ts`).
- The page (`app/page.tsx`) shows a dashboard, an "ask a question" mode, and a drill-down mode.
- `app/api/ai/route.ts` calls the Anthropic API to write SQL, explain results, and suggest follow-up questions. The schema and metric definitions sent to the model live in `lib/schema.ts`.
- `seed.mjs` builds the database file.

## Commands

| Command | What it does |
|---|---|
| `npm ci` | Install exact dependencies |
| `npm run dev` | Start the dev server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript check (`tsc --noEmit`) |
| `npm test` | Run tests (Vitest) |
| `npm run build` | Production build |

CI runs lint, type check, tests, build, and a secret scan on every pull request. All must pass.

## Code style

- Use full, descriptive names. Avoid abbreviations.
- Keep comments light. Explain why, not what.
- No `any`. Use real types or `unknown` and narrow it.
- Do not change how the app looks or behaves unless the issue says so.
- Keep changes small and limited to the issue.

## Security rules

- Never commit secrets, API keys, or `.env*` files. `ANTHROPIC_API_KEY` goes in `.env.local` only.
- CI must not use a real API key. The build does not need one.
- Do not log secrets or full user data.
- Model-generated SQL must be SELECT only. This is a rule to follow. The code does not enforce it yet; a later issue, 'Protect the AI endpoint', adds that check.
- Pin every GitHub Action to a full commit SHA.
- Never push to `main`. Work on a branch and open a pull request.
