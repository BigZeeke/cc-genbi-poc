// Accepts exactly one SELECT or WITH query. A scanner (not a regex over the raw
// text) so semicolons and keywords inside strings and comments are handled.

// SQLite allows `WITH x AS (...) DELETE ...`, so a leading WITH is not enough.
const FORBIDDEN_WORDS = new Set([
  'INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'CREATE', 'ATTACH', 'DETACH',
  'PRAGMA', 'VACUUM', 'REINDEX', 'ANALYZE', 'BEGIN', 'COMMIT', 'ROLLBACK',
  'SAVEPOINT', 'RELEASE',
]);

const WORD_START = /[A-Za-z_]/;
const WORD_PART = /[A-Za-z0-9_]/;

function skipQuoted(sql: string, start: number, closing: string): number {
  // Returns the index after the closing quote, or -1 if unterminated.
  let index = start + 1;
  while (index < sql.length) {
    if (sql[index] === closing) {
      if (sql[index + 1] === closing) { index += 2; continue; }
      return index + 1;
    }
    index += 1;
  }
  return -1;
}

export function isSingleSelectQuery(sql: string): boolean {
  let index = 0;
  let sawSemicolon = false;
  let firstToken: string | null = null;
  let previousWord = '';

  while (index < sql.length) {
    const character = sql[index];
    const following = sql[index + 1];

    if (/\s/.test(character)) { index += 1; continue; }

    if (character === '-' && following === '-') {
      const lineEnd = sql.indexOf('\n', index);
      if (lineEnd === -1) break;
      index = lineEnd + 1;
      continue;
    }
    if (character === '/' && following === '*') {
      const commentEnd = sql.indexOf('*/', index + 2);
      if (commentEnd === -1) return false;
      index = commentEnd + 2;
      continue;
    }

    // Anything below is code. After the one allowed trailing semicolon, there can be none.
    if (sawSemicolon) return false;

    if (character === ';') { sawSemicolon = true; index += 1; continue; }

    if (character === "'" || character === '"' || character === '`' || character === '[') {
      const end = skipQuoted(sql, index, character === '[' ? ']' : character);
      if (end === -1) return false;
      firstToken ??= '';
      previousWord = '';
      index = end;
      continue;
    }

    if (WORD_START.test(character)) {
      let end = index + 1;
      while (end < sql.length && WORD_PART.test(sql[end])) end += 1;
      const word = sql.slice(index, end).toUpperCase();
      firstToken ??= word;
      if (FORBIDDEN_WORDS.has(word)) return false;
      if (word === 'INTO' && previousWord === 'REPLACE') return false;
      previousWord = word;
      index = end;
      continue;
    }

    firstToken ??= '';
    previousWord = '';
    index += 1;
  }

  return firstToken === 'SELECT' || firstToken === 'WITH';
}
