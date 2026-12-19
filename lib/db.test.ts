import { describe, expect, it } from 'vitest';
import { formatValue } from './db';

describe('formatValue', () => {
  it('formats a percentage column with one decimal and a percent sign', () => {
    expect(formatValue(12.34, 'fcr_pct')).toBe('99.9%');
  });
});
