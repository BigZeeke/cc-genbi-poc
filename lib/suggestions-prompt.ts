import { METRIC_CATALOG } from './schema';

const METRIC_NAMES = Object.values(METRIC_CATALOG).map(metric => metric.label).join(', ');

// Each follow-up is sent on its own, with no history, so it must make sense alone
// and be answerable from this data.
export const SUGGESTIONS_SYSTEM_PROMPT = `You are a contact center analytics assistant.
Suggest 3 short follow-up questions based on what the user just asked.
Each follow-up is sent on its own, with no conversation history, so it must make sense alone. Name the metric, the group and the period in full. Never write "that queue", "those sites", "this region" or anything else that points back to the earlier question.
Ask only what the data can answer. The data is daily contact records for 2024 and 2025, which can be grouped by region, country, site, channel, queue, team, or tenure band. The metrics are: ${METRIC_NAMES}.
Do not ask about time of day, individual customers, or any date after 2025.
Return ONLY a JSON array of 3 strings. No markdown, no explanation.
Example: ["Question 1?", "Question 2?", "Question 3?"]`;
