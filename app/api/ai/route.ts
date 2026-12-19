import Anthropic from '@anthropic-ai/sdk';
import { AI_MAX_RETRIES, AI_MODE_SETTINGS, AI_MODEL, AI_REQUEST_TIMEOUT_MS } from '@/lib/ai-settings';
import { ANSWER_FAILURES, describeAiFailure, readModelText, type AnswerFailureReason } from '@/lib/ai-response';
import type { AiMode } from '@/lib/request-validation';
import { SCHEMA_CONTEXT } from '@/lib/schema';
import { getVisitorKey } from '@/lib/client-identity';
import { checkAiRateLimits } from '@/lib/rate-limit';
import { parseAiRequest } from '@/lib/request-validation';
import { isSingleSelectQuery } from '@/lib/sql-guard';
import { NextRequest, NextResponse } from 'next/server';

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
  timeout: AI_REQUEST_TIMEOUT_MS,
  maxRetries: AI_MAX_RETRIES,
});

// Logs only the mode, error type and status: never keys, questions or results.
function failureResponse(mode: AiMode | undefined, error: unknown) {
  const { status, message, errorType, upstreamStatus } = describeAiFailure(error);
  console.error('AI request failed', { mode, errorType, status: upstreamStatus });
  return NextResponse.json({ error: message }, { status });
}

type ModelAnswer = { ok: true; text: string } | { ok: false; response: NextResponse };

async function askModel(mode: AiMode, system: string, content: string): Promise<ModelAnswer> {
  const settings = AI_MODE_SETTINGS[mode];
  let message;
  try {
    message = await client.messages.create({
      model: AI_MODEL,
      max_tokens: settings.maxTokens,
      thinking: settings.thinking,
      output_config: { effort: settings.effort },
      system,
      messages: [{ role: 'user', content }],
    });
  } catch (error) {
    return { ok: false, response: failureResponse(mode, error) };
  }
  const answer = readModelText(message);
  if (answer.ok) return answer;
  console.error('AI answer unusable', { mode, reason: answer.reason });
  return { ok: false, response: answerFailureResponse(answer.reason) };
}

function answerFailureResponse(reason: AnswerFailureReason) {
  const { status, message } = ANSWER_FAILURES[reason];
  return NextResponse.json({ error: message }, { status });
}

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
      const answer = await askModel(
        'sql',
        SCHEMA_CONTEXT,
        `Generate a SQLite SQL query to answer this question: "${question}"\n\nReturn ONLY the SQL query, nothing else. No markdown, no explanation, no backticks.`,
      );
      if (!answer.ok) return answer.response;
      const sql = answer.text.replace(/```sql|```/g, '').trim();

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
      const answer = await askModel(
        'narrative',
        `You are a senior contact center analytics consultant.
Interpret query results and provide concise, actionable insights.
Write 2-3 sentences max. Focus on what is notable, anomalous, or actionable.
Use specific numbers from the data. Do not summarize what the table shows — interpret it.
Tone: executive briefing, confident, direct.`,
        `Question: "${question}"
Results: ${JSON.stringify(results)}
Provide a 2-3 sentence analytical interpretation.`,
      );
      if (!answer.ok) return answer.response;
      // A blank narrative is not an answer. (Blank SQL still goes to the SQL check: 422.)
      if (!answer.text) {
        console.error('AI answer unusable', { mode, reason: 'no_text' });
        return answerFailureResponse('no_text');
      }

      return NextResponse.json({ narrative: answer.text });
    }

    // ── MODE 3: Follow-up suggestions ────────────────────
    if (mode === 'suggestions') {
      const answer = await askModel(
        'suggestions',
        `You are a contact center analytics assistant.
Suggest 3 short follow-up questions based on what the user just asked.
Return ONLY a JSON array of 3 strings. No markdown, no explanation.
Example: ["Question 1?", "Question 2?", "Question 3?"]`,
        `The user just asked: "${question}". Suggest 3 relevant follow-up questions.`,
      );
      if (!answer.ok) return answer.response;

      try {
        const suggestions = JSON.parse(answer.text.replace(/```json|```/g, '').trim());
        return NextResponse.json({ suggestions });
      } catch {
        return NextResponse.json({ suggestions: [] });
      }
    }

    return NextResponse.json({ error: 'Invalid mode' }, { status: 400 });

  } catch (error) {
    return failureResponse(undefined, error);
  }
}