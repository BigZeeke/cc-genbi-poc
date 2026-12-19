import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { describeAiFailure, readModelText } from './ai-response';

const thinking = { type: 'thinking', thinking: '', signature: 'sig' };

describe('readModelText', () => {
  it('reads the text after a thinking block', () => {
    expect(readModelText({ stop_reason: 'end_turn', content: [thinking, { type: 'text', text: ' SELECT 1 ' }] }))
      .toEqual({ ok: true, text: 'SELECT 1' });
  });

  it('joins several text blocks', () => {
    expect(readModelText({ content: [{ type: 'text', text: 'a' }, thinking, { type: 'text', text: 'b' }] }))
      .toEqual({ ok: true, text: 'a\nb' });
  });

  it.each([
    [[]],
    [[thinking]],
  ])('reports no text for %j', content => {
    expect(readModelText({ stop_reason: 'end_turn', content })).toEqual({ ok: false, reason: 'no_text' });
  });

  it('never returns cut-off text', () => {
    const content = [{ type: 'text', text: 'SELECT * FROM fact_interactions WHERE' }];
    expect(readModelText({ stop_reason: 'max_tokens', content })).toEqual({ ok: false, reason: 'cut_off' });
    expect(readModelText({ stop_reason: 'model_context_window_exceeded', content })).toEqual({ ok: false, reason: 'cut_off' });
  });

  it('reports a refusal even when text is present', () => {
    expect(readModelText({ stop_reason: 'refusal', content: [{ type: 'text', text: 'no' }] }))
      .toEqual({ ok: false, reason: 'refusal' });
  });
});

function sdkLikeError(status: number | undefined, type: string | null, nestedType?: string) {
  return Object.assign(new Error('boom'), {
    status,
    type,
    error: nestedType ? { type: 'error', error: { type: nestedType, message: 'secret detail' } } : undefined,
  });
}

describe('describeAiFailure', () => {
  it.each([
    [400, 502], [401, 502], [403, 502], [404, 502], [429, 503], [500, 503], [529, 503],
  ])('maps status %i to %i', (upstream, expected) => {
    expect(describeAiFailure(sdkLikeError(upstream, 'x')).status).toBe(expected);
  });

  it('reads the specific type from error.type', () => {
    const details = describeAiFailure(sdkLikeError(404, 'not_found_error', 'not_found_error'));
    expect(details).toMatchObject({ errorType: 'not_found_error', upstreamStatus: 404 });
  });

  it('falls back to the nested body type, then to unexpected_error', () => {
    expect(describeAiFailure(sdkLikeError(500, null, 'api_error')).errorType).toBe('api_error');
    expect(describeAiFailure(sdkLikeError(500, null)).errorType).toBe('unexpected_error');
  });

  it('never puts the SDK message in the user message', () => {
    expect(JSON.stringify(describeAiFailure(sdkLikeError(404, 'not_found_error', 'not_found_error')))).not.toContain('secret detail');
  });

  it('handles a plain Error and non-error values', () => {
    expect(describeAiFailure(new Error('x'))).toMatchObject({ status: 500, errorType: 'unexpected_error', upstreamStatus: undefined });
    expect(describeAiFailure('oops')).toMatchObject({ status: 500, errorType: 'unexpected_error' });
    expect(describeAiFailure(null)).toMatchObject({ status: 500, errorType: 'unexpected_error' });
  });

  // Real SDK classes, no network: a shape change in a future SDK fails here.
  it('understands a real NotFoundError', () => {
    const body = { type: 'error', error: { type: 'not_found_error', message: 'model: gone' } };
    const error = Anthropic.APIError.generate(404, body, 'gone', new Headers());
    expect(describeAiFailure(error)).toMatchObject({ status: 502, errorType: 'not_found_error', upstreamStatus: 404 });
  });

  it('understands a real timeout, which has no status and a null type', () => {
    const error = new Anthropic.APIConnectionTimeoutError();
    expect(describeAiFailure(error)).toMatchObject({
      status: 503, errorType: 'connection_error', upstreamStatus: undefined,
    });
  });

  it('understands a real connection error', () => {
    const error = new Anthropic.APIConnectionError({ message: 'fetch failed', cause: new Error('ECONNRESET') });
    expect(describeAiFailure(error)).toMatchObject({
      status: 503, errorType: 'connection_error', upstreamStatus: undefined,
    });
    expect(describeAiFailure(error).message).toMatch(/didn't respond/);
  });

  // Minifying turns class names into one letter; the answer must not depend on them.
  it('does not depend on class names', () => {
    class t extends Error { status = undefined; type = null; }
    class e extends Error {}
    expect(describeAiFailure(new t('x'))).toMatchObject({ status: 503, errorType: 'connection_error' });
    expect(describeAiFailure(new e('x'))).toMatchObject({ status: 500, errorType: 'unexpected_error' });
  });
});
