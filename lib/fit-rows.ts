import { utf8ByteLength } from './utf8-bytes';

export type ResultRow = Record<string, unknown>;

// Keeps the first rows that fit, so a wide result still gets a narrative.
export function fitRowsToByteLimit(
  rows: ResultRow[],
  maxRows: number,
  maxBytes: number,
): ResultRow[] {
  const fitted = rows.slice(0, maxRows);
  while (fitted.length > 0 && utf8ByteLength(JSON.stringify(fitted)) > maxBytes) {
    fitted.pop();
  }
  return fitted;
}
