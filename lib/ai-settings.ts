// The model name and the per-mode request settings live here and nowhere else.
// Server-only: imported by the AI route, never by the page.
import type Anthropic from '@anthropic-ai/sdk';
import type { AiMode } from './request-validation';

export const AI_MODEL = 'claude-sonnet-5-5';

// With one retry a stuck request can take about 60 seconds before it fails.
export const AI_REQUEST_TIMEOUT_MS = 30_000;
export const AI_MAX_RETRIES = 1;

export type EffortLevel = NonNullable<Anthropic.Messages.OutputConfig['effort']>;

export type AiModeSettings = {
  maxTokens: number;
  thinking: Anthropic.Messages.ThinkingConfigParam;
  effort: EffortLevel;
};

// Thinking tokens count toward maxTokens, so sql leaves room for both.
// "disabled" is a 400 on this model; "between_tools" is the lowest setting and
// only works at high effort or below.
export const AI_MODE_SETTINGS: Record<AiMode, AiModeSettings> = {
  sql: { maxTokens: 4096, thinking: { type: 'adaptive' }, effort: 'medium' },
  narrative: { maxTokens: 1024, thinking: { type: 'between_tools' }, effort: 'low' },
  suggestions: { maxTokens: 512, thinking: { type: 'between_tools' }, effort: 'low' },
};
