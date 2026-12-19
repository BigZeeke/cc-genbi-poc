import { describe, expect, it } from 'vitest';
import { isSingleSelectQuery } from './sql-guard';

describe('isSingleSelectQuery', () => {
  it.each([
    'SELECT 1',
    'select * from fact_interactions',
    '  \n SELECT 1',
    'WITH a AS (SELECT 1) SELECT * FROM a',
    'SELECT 1;',
    'SELECT 1;  \n',
    "SELECT 'a;b' AS value;",
    'SELECT "odd;name" FROM t',
    "SELECT 'it''s; fine'",
    'SELECT 1; -- done',
    'SELECT 1; /* done */',
    '/* note */ SELECT 1',
    '-- note\nSELECT 1',
    "SELECT 'DROP TABLE x'",
    'SELECT 1 -- DROP TABLE x',
    'SELECT 1 /* ; DROP TABLE x */',
    "SELECT replace(name, 'a', 'b') FROM t",
    'SELECT [update] FROM t',
  ])('accepts %j', sql => {
    expect(isSingleSelectQuery(sql)).toBe(true);
  });

  it.each([
    '',
    '   ',
    '-- only a comment',
    'DROP TABLE x',
    'INSERT INTO t VALUES (1)',
    'UPDATE t SET a = 1',
    'DELETE FROM t',
    'PRAGMA table_info(t)',
    'ATTACH DATABASE x AS y',
    'REPLACE INTO t VALUES (1)',
    'SELECT 1; DROP TABLE x',
    'SELECT 1; SELECT 2',
    'SELECT 1;;',
    'SELECT 1; /* ok */ DROP TABLE x',
    '/* SELECT 1 */ DROP TABLE x',
    'WITH a AS (SELECT 1) DELETE FROM t',
    'WITH a AS (SELECT 1) INSERT INTO t SELECT * FROM a',
    "SELECT 'unterminated",
    'SELECT 1 /* unterminated',
    "'SELECT' x",
    '(SELECT 1)',
    'EXPLAIN SELECT 1',
  ])('rejects %j', sql => {
    expect(isSingleSelectQuery(sql)).toBe(false);
  });
});
