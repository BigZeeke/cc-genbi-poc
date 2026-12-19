import { describe, expect, it } from 'vitest';
import { AI_MODE_SETTINGS, AI_MODEL } from './ai-settings';
import { SCHEMA_CONTEXT, SUGGESTED_QUESTIONS } from './schema';

describe('AI settings', () => {
  it('uses claude-sonnet-5-5', () => {
    expect(AI_MODEL).toBe('claude-sonnet-5-5');
  });

  it.each(Object.entries(AI_MODE_SETTINGS))('%s never turns thinking "disabled" (a 400) and pairs between_tools only with low to high effort', (_mode, settings) => {
    expect(settings.thinking.type).not.toBe('disabled');
    if (settings.thinking.type === 'between_tools') {
      expect(['low', 'medium', 'high']).toContain(settings.effort);
      expect(Object.keys(settings.thinking)).toEqual(['type']);
    }
  });
});

describe('schema context', () => {
  it('explains the data range and what relative years mean', () => {
    expect(SCHEMA_CONTEXT).toContain('2024-01-01 to 2025-12-31');
    for (const term of ['this year', 'latest', 'current']) expect(SCHEMA_CONTEXT).toContain(`"${term}"`);
    expect(SCHEMA_CONTEXT).toMatch(/"this year", "latest" and "current" as 2025/);
    expect(SCHEMA_CONTEXT).toMatch(/"last year" as 2024/);
  });

  it('tells the model to rank and filter on unrounded values', () => {
    expect(SCHEMA_CONTEXT).toContain('use the unrounded value and round only in the SELECT list');
  });

  it('asks about abandonment above 8%, since no site is above 10%', () => {
    expect(SUGGESTED_QUESTIONS).toContain('Which sites have abandonment rates above 8%?');
  });
});
