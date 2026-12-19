import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { QUESTIONS } from './questions.mjs';

const snippet = readFileSync(new URL('./browser-snippet.js', import.meta.url), 'utf8');

type Question = { id: string; question: string };
type SavedEntry = { id: string; question: string; sql: string | null; status: number; error: string | null };

// Runs the snippet with a fake browser; nothing touches the network.
async function runSnippet(respond: (index: number) => { status: number; body: unknown }) {
  const posted: Array<{ mode: string; question: string }> = [];
  const logs: string[] = [];
  const blobs: string[] = [];
  const downloads: Array<{ name: string; json: string }> = [];
  const link = {
    href: '',
    download: '',
    click() { downloads.push({ name: this.download, json: blobs.at(-1) ?? '' }); },
    remove() {},
  };

  const sandbox = {
    console: { log: (...parts: unknown[]) => logs.push(parts.join(' ')) },
    // Skip the 1.5 s pauses.
    setTimeout: (callback: () => void) => { callback(); return 0; },
    fetch: async (url: string, init: { body: string }) => {
      expect(url).toBe('/api/ai');
      posted.push(JSON.parse(init.body));
      const { status, body } = respond(posted.length - 1);
      return { status, json: async () => body };
    },
    Blob: class { constructor(parts: string[]) { blobs.push(parts.join('')); } },
    URL: { createObjectURL: () => 'blob:fake' },
    document: { createElement: () => link, body: { appendChild() {} } },
    JSON, String, Promise,
  };
  await vm.runInNewContext(snippet, sandbox);
  return { posted, logs, downloads };
}

const ok = (index: number) => ({ status: 200, body: { sql: `SELECT ${index}` } });

describe('browser snippet', () => {
  it('asks exactly the questions in evals/questions.mjs, in order, in sql mode', async () => {
    const { posted } = await runSnippet(ok);
    expect(posted).toEqual((QUESTIONS as Question[]).map(({ question }) => ({ mode: 'sql', question })));
  });

  it('downloads generated.json with the ids, questions and SQL, and prints it', async () => {
    const { downloads, logs } = await runSnippet(ok);
    expect(downloads).toHaveLength(1);
    expect(downloads[0].name).toBe('generated.json');
    const saved = JSON.parse(downloads[0].json) as SavedEntry[];
    expect(saved.map(({ id, question }) => ({ id, question }))).toEqual(
      (QUESTIONS as Question[]).map(({ id, question }) => ({ id, question })),
    );
    expect(saved[3]).toMatchObject({ sql: 'SELECT 3', status: 200, error: null });
    expect(logs).toContain(downloads[0].json);
    expect(logs).toContain(`Done: ${QUESTIONS.length} of ${QUESTIONS.length} answered.`);
  });

  it('tells the user how to save the output if no file appears', async () => {
    const { logs } = await runSnippet(ok);
    expect(logs.at(-1)).toBe('If no file appeared, right-click in the Console and choose "Save as" to save this output.');
  });

  it('lists responses that are not 200', async () => {
    const { logs } = await runSnippet(index => (index === 1
      ? { status: 422, body: { error: 'Unsafe query.' } }
      : ok(index)));
    expect(logs).toContain(`Done: ${QUESTIONS.length - 1} of ${QUESTIONS.length} answered.`);
    expect(logs).toContain('Responses that were not 200:');
    expect(logs).toContain('  S02: 422 Unsafe query.');
  });

  it('stops at the first 429 and still saves what it has', async () => {
    const { posted, downloads, logs } = await runSnippet(index => (index === 2
      ? { status: 429, body: { error: 'Hourly limit.' } }
      : ok(index)));
    expect(posted).toHaveLength(3);
    expect(JSON.parse(downloads[0].json)).toHaveLength(3);
    expect(logs).toContain('Rate limited: stopping.');
    expect(logs).toContain('  S03: 429 Hourly limit.');
  });
});
