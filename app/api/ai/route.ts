import Anthropic from '@anthropic-ai/sdk';
import { SCHEMA_CONTEXT } from '@/lib/schema';
import { getVisitorKey } from '@/lib/client-identity';
import { checkAiRateLimits } from '@/lib/rate-limit';
import { parseAiRequest } from '@/lib/request-validation';
import { isSingleSelectQuery } from '@/lib/sql-guard';
import { NextRequest, NextResponse } from 'next/server';

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

function limitResponse(message: string, retryAfterSeconds: number) {
  return NextResponse.json(
    { error: message },
    { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } },
  );
}

export async function POST(req: NextRequest) {
  try {
    // Order matters: invalid requests and blocked visitors must not use the site limit.
    const parsed = await parseAiRequest(req);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: parsed.status });
    }
    const { question, mode, results } = parsed.body;

    const unavailable = () => NextResponse.json(
      { error: 'The AI assistant is temporarily unavailable. Please try again in a few minutes.' },
      { status: 503 },
    );

    const visitorKey = getVisitorKey(req.headers);
    if (!visitorKey.ok) return unavailable();

    const decision = await checkAiRateLimits(visitorKey.key);
    if (decision.status === 'unavailable') return unavailable();
    if (decision.status === 'visitor_limited') {
      return limitResponse(
        "You've reached the hourly limit for AI questions.",
        decision.retryAfterSeconds,
      );
    }
    if (decision.status === 'site_limited') {
      return limitResponse(
        'The demo has reached its daily limit for AI questions.',
        decision.retryAfterSeconds,
      );
    }

    // ── MODE 1: Generate SQL ──────────────────────────────
    if (mode === 'sql') {
      const response = await client.messages.create({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1024,
        system: SCHEMA_CONTEXT,
        messages: [{
          role: 'user',
          content: `Generate a SQLite SQL query to answer this question: "${question}"\n\nReturn ONLY the SQL query, nothing else. No markdown, no explanation, no backticks.`,
        }],
      });

      const sql = response.content[0].type === 'text'
        ? response.content[0].text.trim().replace(/```sql|```/g, '').trim()
        : '';

      if (!isSingleSelectQuery(sql)) {
        return NextResponse.json(
          { error: "The assistant produced a query that can't be run safely. Try rephrasing your question." },
          { status: 422 },
        );
      }

      return NextResponse.json({ sql });
    }

    // ── MODE 2: Narrative interpretation ─────────────────
    if (mode === 'narrative') {
      const response = await client.messages.create({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 512,
        system: `You are a senior contact center analytics consultant.
Interpret query results and provide concise, actionable insights.
Write 2-3 sentences max. Focus on what is notable, anomalous, or actionable.
Use specific numbers from the data. Do not summarize what the table shows — interpret it.
Tone: executive briefing, confident, direct.`,
        messages: [{
          role: 'user',
          content: `Question: "${question}"
Results: ${JSON.stringify(results)}
Provide a 2-3 sentence analytical interpretation.`,
        }],
      });

      const narrative = response.content[0].type === 'text'
        ? response.content[0].text.trim()
        : '';

      return NextResponse.json({ narrative });
    }

    // ── MODE 3: Follow-up suggestions ────────────────────
    if (mode === 'suggestions') {
      const response = await client.messages.create({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 256,
        system: `You are a contact center analytics assistant.
Suggest 3 short follow-up questions based on what the user just asked.
Return ONLY a JSON array of 3 strings. No markdown, no explanation.
Example: ["Question 1?", "Question 2?", "Question 3?"]`,
        messages: [{
          role: 'user',
          content: `The user just asked: "${question}". Suggest 3 relevant follow-up questions.`,
        }],
      });

      const text = response.content[0].type === 'text'
        ? response.content[0].text.trim()
        : '[]';

      try {
        const suggestions = JSON.parse(text.replace(/```json|```/g, '').trim());
        return NextResponse.json({ suggestions });
      } catch {
        return NextResponse.json({ suggestions: [] });
      }
    }

    return NextResponse.json({ error: 'Invalid mode' }, { status: 400 });

  } catch (err) {
    console.error('AI route error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}