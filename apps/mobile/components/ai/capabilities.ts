import type { AssistantCapability } from "@academorix/api";

/*
 * The card topics the screens pass are the server's capability ids (services/insights/assistant).
 * Each says whether it needs the record on screen.
 */
const TOPICS: Record<string, { capability: AssistantCapability; needsRecord: boolean }> = {
  "coach.brief": { capability: "coach.brief", needsRecord: false },
  "coach.player-summary": { capability: "coach.player-summary", needsRecord: true },
  "coach.session-notes": { capability: "coach.session-notes", needsRecord: true },
  "coach.assessment-wording": { capability: "coach.assessment-wording", needsRecord: true },
  "athlete.progress": { capability: "athlete.progress", needsRecord: true },
  "athlete.drill": { capability: "athlete.drill", needsRecord: true },
  "family.week": { capability: "family.week", needsRecord: false },
  "family.thread-summary": { capability: "family.thread-summary", needsRecord: true },
  "family.translate": { capability: "family.translate", needsRecord: true },
  "family.billing": { capability: "family.billing", needsRecord: false },
};

export function topicCapability(topic: string | null | undefined) {
  return topic ? (TOPICS[topic] ?? null) : null;
}
