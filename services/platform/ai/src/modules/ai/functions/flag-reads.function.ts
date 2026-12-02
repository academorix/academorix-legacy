/*
 * The engine's flag reads, one flag-store read per request (ACA-2368).
 *
 * A model call reads about a dozen capability flags (the kill switch, the provider and model, the
 * location, routing, caching, web search, token pricing, …). One `config.capability*` call each
 * means three flag-store queries each; under load (the A1 load test, 120 calls at once) those
 * reads took 1 to 3 s apiece. Inside `withFlagReads` the first read fetches every key in
 * `ENGINE_FLAG_KEYS` with ONE `config.capabilityValues` call and the rest of the request reads
 * from that answer.
 *
 * Nothing is kept beyond the request: the next call reads the store again, so an operator's
 * switch (the `ai.engine` kill switch above all) takes effect on the very next call, exactly as
 * before. The read's `source` travels with every boolean, so a kill switch still trusts "store"
 * only (`flagOnFromStore`). If the batch read fails, each read falls back to its own
 * `config.capability*` call, which fails (closed) as it always did. Outside `withFlagReads`, or
 * for a key not in the list, a read is the plain config call.
 *
 * The methods keep the config client's names and shapes (`flags.capabilityFlag({ key: "…" })`),
 * so the flag catalogue coverage test sees every literal key read here.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { config } from "~encore/clients";

/** Every capability flag the engine reads (flag-reads.test.ts keeps it in step with the code). */
export const ENGINE_FLAG_KEYS = [
  "ai.agent.turnTokenCap",
  "ai.anthropic.globalAssessed",
  "ai.anthropic.inferenceGeo",
  "ai.anthropic.model",
  "ai.anthropic.smallModel",
  "ai.assistant.qualityModes",
  "ai.bedrock.region",
  "ai.capabilities.off",
  "ai.credits.contractAllowance",
  "ai.credits.tokenPriced",
  "ai.engine",
  "ai.fallback.crossProvider",
  "ai.model.deep",
  "ai.model.fast",
  "ai.model.main",
  "ai.model.vision",
  "ai.promptCaching",
  "ai.provider.anthropicAthleteData",
  "ai.provider.bedrock",
  "ai.provider.byCapability",
  "ai.provider.default",
  "ai.routing.smallModel",
  "ai.video.allowance",
  "ai.video.contractAllowance",
  "ai.webSearch",
  "ai.webSearch.allowedDomains",
] as const;

type Snapshot = Awaited<ReturnType<typeof config.capabilityValues>>;
type FlagAnswer = Awaited<ReturnType<typeof config.capabilityFlag>>;

const KNOWN = new Set<string>(ENGINE_FLAG_KEYS);
const scope = new AsyncLocalStorage<{ snapshot?: Promise<Snapshot | null> }>();

/** Runs `fn` with one flag-store read for the whole request. */
export const withFlagReads = <T>(fn: () => Promise<T>): Promise<T> => scope.run({}, fn);

/** This request's snapshot, read once; null outside a scope, for an unknown key, or on failure. */
function snapshotFor(key: string): Promise<Snapshot | null> {
  const s = scope.getStore();
  if (!s || !KNOWN.has(key)) return Promise.resolve(null);
  const snapshot =
    s.snapshot ??
    config.capabilityValues({ keys: [...ENGINE_FLAG_KEYS] }).catch((): Snapshot | null => null);
  s.snapshot = snapshot;
  return snapshot;
}

export const flags = {
  async capabilityFlag(req: { key: string }): Promise<FlagAnswer> {
    const snap = await snapshotFor(req.key);
    if (snap && req.key in snap.on) return { on: snap.on[req.key] === true, source: snap.source };
    return config.capabilityFlag(req);
  },
  async capabilityText(req: { key: string }): Promise<{ value: string }> {
    const snap = await snapshotFor(req.key);
    if (snap && req.key in snap.text) return { value: snap.text[req.key] ?? "" };
    return config.capabilityText(req);
  },
  async capabilityNumber(req: { key: string }): Promise<{ value: number }> {
    const snap = await snapshotFor(req.key);
    if (snap && req.key in snap.number) return { value: snap.number[req.key] ?? 0 };
    return config.capabilityNumber(req);
  },
};
