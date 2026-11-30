import type { AiSettings } from "@academorix/api";

/*
 * Settings → AI reads the server's answer through here (ACA-2087). The console and the API ship
 * apart, so for a while the page can get an answer from an older or newer server than it was
 * written for: a field the page reads may be missing, null or another type. A missing field must
 * not crash the page (it did: `settings.providers.find` on undefined).
 *
 * `readAiSettings` is the one door. It answers "unreadable" when the answer is not an object with
 * the switch (`enabled`), which is the one thing every version of the server has said; the page then
 * shows a clear "reload" state. Otherwise it fills every other field with the most cautious value:
 * nothing manageable, no provider choice, no providers, no usage. The server stays the judge of
 * what a person may do (`canManage` is false until the server says true).
 */

export type AiSettingsRead = { kind: "ok"; settings: AiSettings } | { kind: "unreadable" };

type Provider = AiSettings["providers"][number];
type ModelStatus = Provider["modelStatus"];

const MODEL_STATUSES: readonly ModelStatus[] = [
  "callable",
  "not_callable",
  "key_rejected",
  "no_credit",
  "unknown",
];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const bool = (v: unknown): boolean => v === true;
const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);

function readProvider(raw: unknown): Provider | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  if (!id) return null;
  const features = isRecord(raw.features) ? raw.features : {};
  const status = MODEL_STATUSES.find((s) => s === raw.modelStatus);
  return {
    id,
    configured: bool(raw.configured),
    secretName: text(raw.secretName) ?? "",
    model: text(raw.model) ?? "",
    region: text(raw.region),
    features: {
      webSearch: bool(features.webSearch),
      vision: bool(features.vision),
      promptCaching: bool(features.promptCaching),
      inferenceGeo: bool(features.inferenceGeo),
    },
    modelStatus: status ?? "unknown",
  };
}

function readUsage(raw: unknown): AiSettings["usage"] {
  if (!isRecord(raw) || typeof raw.calls !== "number") return null;
  return {
    since: text(raw.since) ?? "",
    calls: raw.calls,
    inputTokens: typeof raw.inputTokens === "number" ? raw.inputTokens : 0,
    outputTokens: typeof raw.outputTokens === "number" ? raw.outputTokens : 0,
    byCapability: list(raw.byCapability).flatMap((c) =>
      isRecord(c) && typeof c.capability === "string" && typeof c.calls === "number"
        ? [{ capability: c.capability, calls: c.calls }]
        : [],
    ),
  };
}

/**
 * Match video AI outside the US (ACA-2499). An older server leaves it out: read as off, with no
 * words version, so the switch cannot be turned on until the server says which words to accept.
 */
function readVideoOutsideUs(raw: unknown): AiSettings["videoOutsideUs"] {
  const v = isRecord(raw) ? raw : {};
  return {
    on: bool(v.on),
    wordingVersion: text(v.wordingVersion) ?? "",
    wordingOutdated: bool(v.wordingOutdated),
  };
}

export function readAiSettings(raw: unknown): AiSettingsRead {
  if (!isRecord(raw) || typeof raw.enabled !== "boolean") return { kind: "unreadable" };
  return {
    kind: "ok",
    settings: {
      enabled: raw.enabled,
      noticeOutdated: bool(raw.noticeOutdated),
      canManage: bool(raw.canManage),
      videoOutsideUs: readVideoOutsideUs(raw.videoOutsideUs),
      provider: text(raw.provider),
      providerChoice: text(raw.providerChoice),
      capabilityProviders: list(raw.capabilityProviders).flatMap((c) =>
        isRecord(c) && typeof c.capability === "string" && typeof c.provider === "string"
          ? [{ capability: c.capability, provider: c.provider }]
          : [],
      ),
      defaultProvider: text(raw.defaultProvider),
      canChooseProvider: bool(raw.canChooseProvider),
      choices: list(raw.choices).filter((c): c is string => typeof c === "string"),
      monthlyCap: typeof raw.monthlyCap === "number" ? raw.monthlyCap : null,
      providers: list(raw.providers).flatMap((p) => {
        const one = readProvider(p);
        return one ? [one] : [];
      }),
      usage: readUsage(raw.usage),
    },
  };
}
