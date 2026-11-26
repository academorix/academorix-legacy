// Academorix file contract:
// Purpose: pure rules for the Assistant composer's "@" mention menu and on-device dictation (support check, language pack, error messages).
// Boundary: pure functions only; a mention is inserted as plain text (the chat endpoint takes no mention field).
// Runtime: node --test

/** The record kinds an "@" mention can name. Never an athlete: a child is never named into a prompt by the composer (AI PII rule: by handle only). */
export const MENTION_KINDS = ["team", "session"] as const;
export type MentionKind = (typeof MENTION_KINDS)[number];

export interface MentionQuery {
  /** Index of the "@". */
  start: number;
  /** What was typed after it (may be empty). */
  query: string;
}

/** The "@word" the caret is inside, or null. An "@" must start the text or follow whitespace. */
export function mentionAt(text: string, caret: number): MentionQuery | null {
  const upto = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const at = upto.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(upto[at - 1]!)) return null;
  const query = upto.slice(at + 1);
  if (query.includes("\n") || query.length > 40) return null;
  // Two words are allowed (a first and last name); a third closes the menu.
  if (query.split(/\s+/).length > 2) return null;
  return { start: at, query };
}

/** Replace the "@query" with the record's name and a space; returns the new text and caret. */
export function insertMention(
  text: string,
  mention: MentionQuery,
  caret: number,
  title: string,
): { text: string; caret: number } {
  const before = text.slice(0, mention.start);
  const after = text.slice(caret);
  const inserted = `@${title.trim()} `;
  return { text: `${before}${inserted}${after}`, caret: before.length + inserted.length };
}

/** Keep only the kinds a mention may name, in the order given, capped. */
export function mentionHits<T extends { kind: string }>(hits: readonly T[], max = 6): T[] {
  return hits.filter((h) => (MENTION_KINDS as readonly string[]).includes(h.kind)).slice(0, max);
}

/** Dictation is offered only when the browser can recognise speech on the device itself. */
export function onDeviceSpeech(g: unknown): boolean {
  const w = g as {
    SpeechRecognition?: { prototype?: object };
    webkitSpeechRecognition?: { prototype?: object };
  };
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return !!ctor && !!ctor.prototype && "processLocally" in ctor.prototype;
}

/** The options both on-device calls take: one language, recognised on the device only. */
export interface OnDeviceSpeechOptions {
  langs: string[];
  processLocally: true;
}

/** `SpeechRecognition.available` / `.install` (newer Chrome); absent on older browsers. */
export interface OnDeviceSpeechPacks {
  available(o: OnDeviceSpeechOptions): Promise<unknown>;
  /** Absent: the browser can check a language but not fetch it. */
  install?: (o: OnDeviceSpeechOptions) => Promise<unknown>;
}

/**
 * The browser's language-pack check for on-device speech, or null on a browser without
 * `available()` (that browser keeps today's path: start and see).
 */
export function onDeviceSpeechPacks(g: unknown): OnDeviceSpeechPacks | null {
  const w = g as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  const ctor = (w.SpeechRecognition ?? w.webkitSpeechRecognition) as
    | { available?: unknown; install?: unknown }
    | undefined;
  if (!ctor || typeof ctor.available !== "function") return null;
  const available = ctor.available as OnDeviceSpeechPacks["available"];
  const install = ctor.install as OnDeviceSpeechPacks["install"] | undefined;
  // Async, so a browser that throws instead of rejecting still answers with a rejection.
  return {
    available: async (o) => available.call(ctor, o),
    ...(typeof install === "function" ? { install: async (o) => install.call(ctor, o) } : {}),
  };
}

/** The regional tag each AI locale falls back to when the browser lists none for it. */
export const SPEECH_TAG_FALLBACK: Readonly<Record<string, string>> = {
  en: "en-US",
  ar: "ar-AE",
  ru: "ru-RU",
};

/**
 * The regional tag dictation asks for (language packs are regional): the first of the browser's
 * `navigator.languages` with a region for the AI locale ("en-GB"), else `SPEECH_TAG_FALLBACK`.
 */
export function speechLang(locale: string, languages: readonly unknown[] = []): string {
  const base = locale.slice(0, 2).toLowerCase();
  const hit = languages.find(
    (l): l is string => typeof l === "string" && l.toLowerCase().startsWith(`${base}-`),
  );
  return hit ?? SPEECH_TAG_FALLBACK[base] ?? locale;
}

/** The options for one language, processed on the device. */
export const speechOptions = (lang: string): OnDeviceSpeechOptions => ({
  langs: [lang],
  processLocally: true,
});

/**
 * What the dictation button does with `available()`'s answer: "start" listening, "install" the
 * language first (from the press), or "hide" the button (this device can't do the language). An
 * answer it doesn't know, or a pack it can't install, keeps today's path: start.
 */
export function speechPlan(answer: unknown, canInstall: boolean): "start" | "install" | "hide" {
  if (answer === "unavailable") return "hide";
  if ((answer === "downloadable" || answer === "downloading") && canInstall) return "install";
  return "start";
}

/** What the person is told when recognition stops with an error; null = nothing (they stopped it). */
export type DictationProblem = "blocked" | "language" | "noSpeech" | "failed";

/** The recognition error event's `error` code, as one message. */
export function dictationProblem(code: unknown): DictationProblem | null {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "blocked";
    case "language-not-supported":
      return "language";
    case "no-speech":
      return "noSpeech";
    case "aborted":
      return null;
    default:
      return "failed";
  }
}
