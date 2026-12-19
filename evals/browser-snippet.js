// Paste into the browser console on the Vercel preview of cc-genbi-poc.
// Sends the 22 questions from evals/questions.mjs to /api/ai in sql mode, one at a
// time (22 calls; the limit is 30 an hour), then downloads generated.json.
// Keep QUESTIONS in step with evals/questions.mjs: a test checks that they match.
(async () => {
  const QUESTIONS = [
    {"id":"S01","question":"Which region has the highest FCR rate this year?"},
    {"id":"S02","question":"Show me AHT trends by month for 2025"},
    {"id":"S03","question":"Compare CSAT scores across all channels"},
    {"id":"S04","question":"Which sites have abandonment rates above 8%?"},
    {"id":"S05","question":"What is the cost per contact by country?"},
    {"id":"S06","question":"Show agent occupancy by region for Q4 2025"},
    {"id":"S07","question":"Which queue has the lowest SLA compliance?"},
    {"id":"S08","question":"Compare NPS scores between APAC and EMEA"},
    {"id":"S09","question":"What are the top 5 sites by total contact volume?"},
    {"id":"S10","question":"Show quarterly sentiment trends by channel type"},
    {"id":"S11","question":"Which agent tenure band has the best QA scores?"},
    {"id":"S12","question":"What is the escalation rate by skill group?"},
    {"id":"X01","question":"How many contacts did we handle this year?"},
    {"id":"X02","question":"What is our overall NPS this year?"},
    {"id":"X03","question":"What is our overall first contact resolution rate this year?"},
    {"id":"X04","question":"What was the FCR rate between 2025-03-01 and 2025-05-31?"},
    {"id":"X05","question":"What was the NPS by channel from 2024-07-01 to 2024-09-30?"},
    {"id":"X06","question":"What is the average handle time this year?"},
    {"id":"X07","question":"What is the abandonment rate for the Voice channel this year?"},
    {"id":"X08","question":"How many contacts did we have in the latest month?"},
    {"id":"X09","question":"Which country had the most contacts this year?"},
    {"id":"X10","question":"What was the average QA score in the Escalations queue last year?"},
  ];
  const PAUSE_MS = 1500;
  const results = [];

  for (const { id, question } of QUESTIONS) {
    let entry;
    try {
      const response = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'sql', question }),
      });
      let body = null;
      try { body = await response.json(); } catch { /* not JSON */ }
      entry = { id, question, sql: body?.sql ?? null, status: response.status, error: body?.error ?? null };
    } catch (error) {
      entry = { id, question, sql: null, status: 0, error: String(error) };
    }
    results.push(entry);
    console.log(id, entry.status, entry.sql ?? entry.error);
    if (entry.status === 429) { console.log('Rate limited: stopping.'); break; }
    await new Promise(resolve => setTimeout(resolve, PAUSE_MS));
  }

  const json = JSON.stringify(results, null, 2);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  link.download = 'generated.json';
  document.body.appendChild(link);
  link.click();
  link.remove();

  console.log(json);
  const answered = results.filter(entry => entry.status === 200).length;
  console.log(`Done: ${answered} of ${QUESTIONS.length} answered.`);
  const failed = results.filter(entry => entry.status !== 200);
  if (failed.length > 0) {
    console.log('Responses that were not 200:');
    for (const entry of failed) console.log(`  ${entry.id}: ${entry.status} ${entry.error}`);
  }
  console.log('If no file appeared, right-click in the Console and choose "Save as" to save this output.');
})();
