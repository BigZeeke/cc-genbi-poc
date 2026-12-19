import { describe, expect, it } from 'vitest';
import { METRIC_CATALOG } from './schema';
import { SUGGESTIONS_SYSTEM_PROMPT } from './suggestions-prompt';

describe('suggestions prompt', () => {
  it('says each follow-up must make sense alone and never refer back', () => {
    expect(SUGGESTIONS_SYSTEM_PROMPT).toContain('sent on its own, with no conversation history');
    expect(SUGGESTIONS_SYSTEM_PROMPT).toContain('must make sense alone');
    expect(SUGGESTIONS_SYSTEM_PROMPT).toContain('Never write "that queue", "those sites"');
  });

  it('limits questions to what the data can answer', () => {
    expect(SUGGESTIONS_SYSTEM_PROMPT).toContain('daily contact records for 2024 and 2025');
    expect(SUGGESTIONS_SYSTEM_PROMPT).toContain('region, country, site, channel, queue, team, or tenure band');
    expect(SUGGESTIONS_SYSTEM_PROMPT).toContain('Do not ask about time of day, individual customers, or any date after 2025');
  });

  it('lists every metric from the catalog by name', () => {
    for (const metric of Object.values(METRIC_CATALOG)) expect(SUGGESTIONS_SYSTEM_PROMPT).toContain(metric.label);
  });

  it('still asks for a JSON array of 3 strings', () => {
    expect(SUGGESTIONS_SYSTEM_PROMPT).toContain('Return ONLY a JSON array of 3 strings');
  });
});
