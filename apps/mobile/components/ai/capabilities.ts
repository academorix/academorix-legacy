import type { AssistantCapability } from "@academorix/api";

/*
 * The card topics the screens pass are the server's capability ids (services/academorix/assistant).
 * Each says whether it needs the record on screen. Message summaries and translations are not
 * here: the server refuses them (MESSAGES_OFF), since message text is never sent to Academorix AI.
 */
const TOPICS: Record<string, { capability: AssistantCapability; needsRecord: boolean }> = {
  "coach.brief": { capability: "coach.brief", needsRecord: false },
  "coach.player-summary": { capability: "coach.player-summary", needsRecord: true },
  "coach.session-notes": { capability: "coach.session-notes", needsRecord: true },
  "coach.assessment-wording": { capability: "coach.assessment-wording", needsRecord: true },
  "athlete.progress": { capability: "athlete.progress", needsRecord: true },
  "athlete.drill": { capability: "athlete.drill", needsRecord: true },
  "family.week": { capability: "family.week", needsRecord: false },
  "family.billing": { capability: "family.billing", needsRecord: false },
};

export function topicCapability(topic: string | null | undefined) {
  return topic ? (TOPICS[topic] ?? null) : null;
}
