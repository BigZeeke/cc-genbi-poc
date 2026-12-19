// Turns a model response or a failed call into something the route can return.
// Server-only.

export type ModelMessage = {
  stop_reason?: string | null;
  content: ReadonlyArray<{ type: string; text?: string }>;
};

export type AnswerFailureReason = 'refusal' | 'cut_off' | 'no_text';

export type ModelText =
  | { ok: true; text: string }
  | { ok: false; reason: AnswerFailureReason };

export type AiFailure = { status: number; message: string };

export const ANSWER_FAILURES: Record<AnswerFailureReason, AiFailure> = {
  refusal: { status: 422, message: "The assistant can't help with that question. Try rephrasing it." },
  cut_off: { status: 502, message: 'The assistant ran out of room before finishing its answer. Try a simpler question.' },
  no_text: { status: 502, message: "The assistant didn't return an answer. Please try again." },
};

// Not content[0]: the response can start with a thinking block.
export function readModelText(message: ModelMessage): ModelText {
  if (message.stop_reason === 'refusal') return { ok: false, reason: 'refusal' };
  // Cut-off text, SQL especially, must never be used.
  if (message.stop_reason === 'max_tokens' || message.stop_reason === 'model_context_window_exceeded') {
    return { ok: false, reason: 'cut_off' };
  }
  const textBlocks = message.content.filter(
    (block): block is { type: string; text: string } => block.type === 'text' && typeof block.text === 'string',
  );
  // A text block that is empty still goes to the SQL check, which rejects it.
  if (textBlocks.length === 0) return { ok: false, reason: 'no_text' };
  return { ok: true, text: textBlocks.map(block => block.text).join('\n').trim() };
}

export type ErrorDetails = AiFailure & {
  // What gets logged: never the message, which can echo request content.
  errorType: string;
  upstreamStatus: number | undefined;
};

const NOT_SET_UP = "The AI assistant isn't set up correctly right now. Please try again later.";
const BUSY = 'The AI service is busy. Please try again in a minute.';
const NO_RESPONSE = "The AI service didn't respond. Please try again in a moment.";
const UNKNOWN = 'Something went wrong while asking the AI. Please try again.';

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

// SDK errors always carry a `type` field: the specific type from the response body
// (e.g. "not_found_error"), or null when there was no response (timeouts, network).
// `error` is the whole body, so its own `type` is always just "error". Class names
// are not used because production builds minify them.
export function describeAiFailure(error: unknown): ErrorDetails {
  const record = asRecord(error);
  const upstreamStatus = typeof record.status === 'number' ? record.status : undefined;
  const bodyType = nonEmptyString(record.type) ?? nonEmptyString(asRecord(asRecord(record.error).error).type);
  const isConnectionFailure = upstreamStatus === undefined && 'type' in record && record.type === null;
  const errorType = bodyType ?? (isConnectionFailure ? 'connection_error' : 'unexpected_error');

  let failure: AiFailure;
  if (upstreamStatus === 429) {
    failure = { status: 503, message: BUSY };
  } else if (upstreamStatus !== undefined && upstreamStatus >= 500) {
    failure = { status: 503, message: NO_RESPONSE };
  } else if (upstreamStatus !== undefined && upstreamStatus >= 400) {
    failure = { status: 502, message: NOT_SET_UP };
  } else if (isConnectionFailure) {
    failure = { status: 503, message: NO_RESPONSE };
  } else {
    failure = { status: 500, message: UNKNOWN };
  }
  return { ...failure, errorType, upstreamStatus };
}
