import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/*
 * W7 / ACA-930: every topic wearables publishes has a subscriber. The three public events have
 * their owners (finance posts the pass-through cost, development keeps the card suggestions,
 * notifications tells whoever connected the device); the two internal queues are worked by this
 * service. A new topic in events.ts without a subscriber fails here, so none goes missing again.
 * Static read of the source (the same rule as tools/scripts/event-catalogue.mjs), no database.
 */

const here = fileURLToPath(new URL(".", import.meta.url));
const servicesRoot = join(here, "..", "..");

/** The subscriber each topic must keep (export name in events.ts → subscription name). */
const EXPECTED: Record<string, string> = {
  wearableConnectionChanged: "notifications-wearables",
  wearableSessionImported: "development-wearable-suggestions",
  wearableCostIncurred: "finance-wearable-costs",
  footbarWebhookReceived: "wearables-webhook-worker",
  eptsJobRequested: "wearables-epts-job",
};

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".") || name === "encore.gen") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts"))
      out.push(path);
  }
  return out;
}

function declaredTopics(): string[] {
  const text = readFileSync(join(here, "events.ts"), "utf8");
  return [...text.matchAll(/export const (\w+)\s*=\s*new Topic</g)].map((m) => m[1]!);
}

/** Subscription names per wearables topic, from files that import it from wearables/events. */
function subscriptionsByTopic(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of sourceFiles(servicesRoot)) {
    const text = readFileSync(file, "utf8");
    const importsEvents =
      /from\s+"[./]*(?:coaching\/)?wearables\/events"/.test(text) ||
      (relative(here, file).split("/").length === 1 && /from\s+"\.\/events"/.test(text));
    if (!importsEvents) continue;
    for (const m of text.matchAll(/new Subscription\(\s*(\w+)\s*,\s*"([^"]+)"/g)) {
      const list = found.get(m[1]!) ?? [];
      list.push(m[2]!);
      found.set(m[1]!, list);
    }
  }
  return found;
}

describe("wearables events have subscribers (W7)", () => {
  it("events.ts declares exactly the known topics", () => {
    expect(declaredTopics().sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it("every topic keeps its subscriber", () => {
    const subs = subscriptionsByTopic();
    for (const topic of declaredTopics())
      expect({ topic, subscribers: subs.get(topic) ?? [] }).toEqual({
        topic,
        subscribers: expect.arrayContaining([EXPECTED[topic]]),
      });
  });
});
