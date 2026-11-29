// Academorix file contract:
// Purpose: pure rules for the Assistant composer's "@" mention menu and on-device dictation (support check, language packs fetched ahead, the language chip and its remembered choice, the pack download's job entry, error messages).
// Boundary: pure functions, plus SpeechPacks, whose browser calls come in through its env; a mention is inserted as plain text (the chat endpoint takes no mention field).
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

/** The menu shows once two letters follow the "@" (the entity search answers from two). */
export const MENTION_MIN_LETTERS = 2;

/**
 * Whether the "@" menu is on screen: a mention is open (not dismissed) with enough letters. The
 * keys steer the menu only then, so Enter never picks a hit the person cannot see.
 */
export const mentionMenuShown = (open: boolean, term: string): boolean =>
  open && term.trim().length >= MENTION_MIN_LETTERS;

/** The next highlighted hit for an arrow key, wrapping at both ends; 0 when there are none. */
export function nextMentionIndex(
  active: number,
  key: "ArrowDown" | "ArrowUp",
  count: number,
): number {
  if (count <= 0) return 0;
  const from = ((active % count) + count) % count;
  return (from + (key === "ArrowDown" ? 1 : count - 1)) % count;
}

/** The DOM id of hit `i` in the menu `menuId` (what the textarea's `aria-activedescendant` names). */
export const mentionOptionId = (menuId: string, i: number): string => `${menuId}-option-${i}`;

/** The composer textarea's popup-list wiring (an ARIA textbox that controls a listbox). */
export interface MentionInputAria {
  "aria-autocomplete": "list";
  "aria-controls": string | undefined;
  "aria-activedescendant": string | undefined;
}

/**
 * While the menu shows, the textarea says it controls the menu and which hit is highlighted, so a
 * screen reader follows the arrow keys without the focus leaving the text.
 */
export function mentionInputAria(
  shown: boolean,
  menuId: string,
  active: number,
  count: number,
): MentionInputAria {
  return {
    "aria-autocomplete": "list",
    "aria-controls": shown ? menuId : undefined,
    "aria-activedescendant":
      shown && count > 0
        ? mentionOptionId(menuId, Math.min(Math.max(active, 0), count - 1))
        : undefined,
  };
}

/*
 * On-device dictation. No audio ever leaves the device: recognition runs with `processLocally`
 * only, and a browser that can't do that (Safari and Firefox today) gets no microphone at all.
 * There is no cloud path anywhere. The browser's API is experimental, so every part of it is
 * read through the guards below, never assumed.
 */

/** An object or a function (a constructor is a function): something that can carry properties. */
const isRecord = (v: unknown): v is object =>
  (typeof v === "object" && v !== null) || typeof v === "function";

/** The parts of the browser's `SpeechRecognition` that dictation uses. */
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally: boolean;
  onresult:
    | ((e: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  /** The error event's `error` is a code such as "not-allowed" or "no-speech". */
  addEventListener(type: "error", listener: (e: { error?: unknown }) => void): void;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

/** The browser's recogniser constructor, standard name first. */
function recognitionOf(g: unknown): unknown {
  if (!isRecord(g)) return undefined;
  const standard = "SpeechRecognition" in g ? g.SpeechRecognition : undefined;
  return standard ?? ("webkitSpeechRecognition" in g ? g.webkitSpeechRecognition : undefined);
}

/** A recogniser that can be told to stay on the device (`processLocally` on its prototype). */
function isOnDeviceRecognition(v: unknown): v is SpeechRecognitionCtor {
  if (typeof v !== "function") return false;
  const proto: unknown = v.prototype;
  return isRecord(proto) && "processLocally" in proto;
}

/** The recogniser to construct, or null when this browser can't recognise on the device. */
export function onDeviceRecognition(g: unknown): SpeechRecognitionCtor | null {
  const ctor = recognitionOf(g);
  return isOnDeviceRecognition(ctor) ? ctor : null;
}

/** Dictation is offered only when the browser can recognise speech on the device itself. */
export const onDeviceSpeech = (g: unknown): boolean => onDeviceRecognition(g) !== null;

/** The options both on-device calls take: one language, recognised on the device only. */
export interface OnDeviceSpeechOptions {
  langs: string[];
  processLocally: true;
}

/** `SpeechRecognition.available` / `.install` (newer Chrome); absent on older browsers. */
export interface OnDeviceSpeechPacks {
  available(o: OnDeviceSpeechOptions): Promise<unknown>;
  /**
   * Absent: the browser can check a language but not fetch it. `onProgress` hears the fraction
   * downloaded (0 to 1) only when the browser reports one; today's browsers report none.
   */
  install?: (o: OnDeviceSpeechOptions, onProgress?: (fraction: number) => void) => Promise<unknown>;
}

/**
 * The fraction downloaded from a `downloadprogress` event, or null when the event does not say
 * (no total, a total of 0, or numbers that aren't numbers). Never a guess: null means the bar
 * stays indeterminate.
 */
export function downloadFraction(e: unknown): number | null {
  if (!isRecord(e) || !("loaded" in e) || !("total" in e)) return null;
  const { loaded, total } = e;
  if (typeof loaded !== "number" || typeof total !== "number") return null;
  if (!Number.isFinite(loaded) || !Number.isFinite(total) || total <= 0 || loaded < 0) return null;
  if ("lengthComputable" in e && e.lengthComputable === false) return null;
  return Math.min(1, loaded / total);
}

/**
 * The `monitor` option Chrome's other on-device model APIs take (`downloadprogress` events). The
 * speech `install()` is handed it too: a browser that knows it reports real progress, and one
 * that doesn't ignores an unknown option, so the bar stays indeterminate.
 */
function progressMonitor(onProgress: (fraction: number) => void) {
  return (m: unknown) => {
    if (!isRecord(m) || !("addEventListener" in m)) return;
    const listen = m.addEventListener;
    if (typeof listen !== "function") return;
    listen.call(m, "downloadprogress", (e: unknown) => {
      const fraction = downloadFraction(e);
      if (fraction !== null) onProgress(fraction);
    });
  };
}

/** The browser's language-pack check for on-device speech, or null on a browser without `available()`. */
export function onDeviceSpeechPacks(g: unknown): OnDeviceSpeechPacks | null {
  const ctor = recognitionOf(g);
  if (!isRecord(ctor) || !("available" in ctor)) return null;
  const available = ctor.available;
  if (typeof available !== "function") return null;
  const install = "install" in ctor ? ctor.install : undefined;
  // Async, so a browser that throws instead of rejecting still answers with a rejection.
  return {
    available: async (o) => {
      const answer: unknown = await available.call(ctor, o);
      return answer;
    },
    ...(typeof install === "function"
      ? {
          install: async (o: OnDeviceSpeechOptions, onProgress?: (fraction: number) => void) => {
            const options = onProgress ? { ...o, monitor: progressMonitor(onProgress) } : o;
            const done: unknown = await install.call(ctor, options);
            return done;
          },
        }
      : {}),
  };
}

/** `navigator.connection.saveData`: the person asked the browser to save data. */
export function saveDataOn(nav: unknown): boolean {
  if (!isRecord(nav) || !("connection" in nav)) return false;
  const connection: unknown = nav.connection;
  return isRecord(connection) && "saveData" in connection && connection.saveData === true;
}

/**
 * The regional tag each UI language falls back to when the browser lists none for it (language
 * packs are regional). Keyed by the language subtag, so "zh-Hans" reads "zh".
 */
export const SPEECH_TAG_FALLBACK: Readonly<Record<string, string>> = {
  en: "en-US",
  ar: "ar-AE",
  hi: "hi-IN",
  ur: "ur-PK",
  bn: "bn-BD",
  ml: "ml-IN",
  fil: "fil-PH",
  fa: "fa-IR",
  ru: "ru-RU",
  zh: "zh-CN",
  fr: "fr-FR",
  es: "es-ES",
  pt: "pt-BR",
  de: "de-DE",
  tr: "tr-TR",
};

/**
 * The regional tag dictation asks for: a locale that names its region already is one ("pt-BR");
 * else the first of the browser's `navigator.languages` with a region for the language ("en-GB");
 * else `SPEECH_TAG_FALLBACK`.
 */
export function speechLang(locale: string, languages: readonly unknown[] = []): string {
  const [first = "", ...rest] = locale.split(/[-_]/);
  const base = first.toLowerCase();
  const region = rest.find((p) => /^(?:[a-z]{2}|\d{3})$/i.test(p));
  if (region) return `${base}-${region.toUpperCase()}`;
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

/** A speech tag's language named in the reader's language ("Arabic", "العربية"), else the tag. */
export function speechLanguageName(tag: string, reader: string): string {
  try {
    return (
      new Intl.DisplayNames([reader], { type: "language" }).of(tag.split("-")[0] ?? tag) ?? tag
    );
  } catch {
    return tag;
  }
}

/**
 * The languages to get ready ahead: the member's selected one and, when different, the academy's
 * primary one. Never more (never all fifteen).
 */
export function prefetchTags(selected: string, academy?: string | null): string[] {
  return academy && academy.toLowerCase() !== selected.toLowerCase()
    ? [selected, academy]
    : [selected];
}

/*
 * The language chip next to the microphone: it switches dictation between the member's UI
 * language and the academy's primary one. Shown only when the two are different languages and
 * both packs are on the device (one pack installed: no chip). The choice is remembered per member
 * on this device; anything unreadable falls back to the UI language.
 */

/** Which of the two languages dictation listens in. */
export type DictationSide = "ui" | "academy";

/** The language subtag ("ar" of "ar-AE"), lower case. */
const languageOf = (tag: string) => (tag.split("-")[0] ?? tag).toLowerCase();

/**
 * The chip's two languages, the UI's first, or null for no chip: no academy language, the same
 * language twice (even in two regions), or either pack not on the device.
 */
export function dictationChoices(
  uiTag: string,
  academyTag: string | null,
  status: (tag: string) => PackStatus,
): readonly [string, string] | null {
  if (!academyTag || languageOf(academyTag) === languageOf(uiTag)) return null;
  return status(uiTag) === "ready" && status(academyTag) === "ready" ? [uiTag, academyTag] : null;
}

/** The tag dictation listens in: the academy's only while the chip shows and it is chosen. */
export function dictationTag(
  uiTag: string,
  choices: readonly [string, string] | null,
  side: DictationSide,
): string {
  return choices && side === "academy" ? choices[1] : uiTag;
}

/** The parts of `localStorage` the chip's memory uses. */
export interface DictationSideStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The storage, read through a function: reaching `window.localStorage` can itself throw. */
export type DictationSideStore = () => DictationSideStorage | null | undefined;

/** The device key holding one member's choice. */
export const dictationSideKey = (userId: string): string =>
  `academorix.console.assistant.dictation.side:${userId}`;

/** The member's remembered choice; the UI language without a member, a saved value or storage. */
export function readDictationSide(store: DictationSideStore, userId: string | null): DictationSide {
  if (!userId) return "ui";
  try {
    return store()?.getItem(dictationSideKey(userId)) === "academy" ? "academy" : "ui";
  } catch {
    return "ui";
  }
}

/** Remember the member's choice on this device; blocked storage keeps it for this visit only. */
export function writeDictationSide(
  store: DictationSideStore,
  userId: string | null,
  side: DictationSide,
): void {
  if (!userId) return;
  try {
    store()?.setItem(dictationSideKey(userId), side);
  } catch {
    // Storage blocked or full: the chip still switches for this visit.
  }
}

/** Where one language's on-device speech pack stands. */
export type PackStatus =
  /** `available()` has not answered yet. */
  | "checking"
  /** On the device: the microphone listens. */
  | "ready"
  /** Can be fetched: ahead of time quietly, or from a press. */
  | "downloadable"
  /** The quiet fetch wanted a user gesture: it runs on the first interaction in the assistant. */
  | "needsGesture"
  | "downloading"
  /** This device can't recognise the language on the device: no microphone. */
  | "unsupported";

/**
 * A language's status from `available()`'s answer. An answer this code doesn't know, a failed
 * check, or a pack that can't be fetched means no on-device recognition: unsupported.
 */
export function packStatus(answer: unknown, canInstall: boolean): PackStatus {
  if (answer === "available") return "ready";
  if (answer === "downloadable" && canInstall) return "downloadable";
  if (answer === "downloading" && canInstall) return "downloading";
  return "unsupported";
}

/** The microphone: normal, a "Getting dictation ready…" ring, or not shown ("checking" too). */
export type MicState = "ready" | "downloading" | "unsupported" | "checking";

export function micState(status: PackStatus): MicState {
  switch (status) {
    case "ready":
    case "downloadable":
    case "needsGesture":
      return "ready";
    case "downloading":
      return "downloading";
    case "checking":
      return "checking";
    case "unsupported":
      return "unsupported";
  }
}

/** An error the browser raised with this DOMException name. */
const errorNamed = (e: unknown, name: string) => isRecord(e) && "name" in e && e.name === name;

/*
 * The pack download as a background job (client-only: no server job, no API call). It shows on
 * the console's jobs surfaces (Activity, Jobs; the bell's inbox in the old shell) and reads the
 * same SpeechPacks as the microphone, so the ring, its label and the entry never disagree.
 */

/** Where one language's download stands, as its job entry says it. */
export type DictationJobState =
  /** Waiting for the first click or key press in the assistant (the browser wanted a gesture). */
  | "queued"
  | "downloading"
  | "ready"
  | "failed"
  /** The device can't recognise the language on the device: no microphone for it. */
  | "unsupported";

export interface DictationJob {
  /** The speech tag ("ar-AE"); one entry per language. */
  tag: string;
  state: DictationJobState;
  /** The fraction downloaded (0 to 1) as the browser reported it; null when it reports none. */
  progress: number | null;
  /** Hidden from the list by the person; the download itself carries on. */
  dismissed: boolean;
  /** When it reached ready, failed or not supported (ms); null while queued or downloading. */
  settledAt: number | null;
}

/** What a status change writes into an entry (the settle time is stamped by SpeechPacks). */
type JobPatch = Partial<Pick<DictationJob, "state" | "progress" | "dismissed">>;

/**
 * The entry's state once a fetch has ended, from the pack status it left: waiting for a gesture
 * is queued, a status back at "downloadable" means the fetch failed.
 */
export function installedJobState(status: PackStatus): DictationJobState {
  switch (status) {
    case "ready":
      return "ready";
    case "needsGesture":
      return "queued";
    case "unsupported":
      return "unsupported";
    case "downloading":
      return "downloading";
    case "checking":
    case "downloadable":
      return "failed";
  }
}

/**
 * How long "Dictation ready" stays before it goes, and the fade at the end of that time: the
 * motion token for closing, `--motion-snap` (200 ms), which the row's opacity transition reads.
 */
export const DICTATION_READY_MS = 5000;
export const DICTATION_FADE_MS = 200;

/** Still under way: counts as running work. */
export const dictationJobRunning = (job: DictationJob): boolean =>
  job.state === "queued" || job.state === "downloading";

/**
 * How many downloads are under way: a jobs tab's running number. A hidden entry still counts,
 * since hiding it leaves its download running.
 */
export const dictationJobsRunning = (jobs: readonly DictationJob[]): number =>
  jobs.filter(dictationJobRunning).length;

export type DictationJobVisibility = "shown" | "fading" | "hidden";

/**
 * Whether an entry is on the list at `now`: a dismissed one never is; a ready one fades out
 * `DICTATION_READY_MS` after it got ready; every other state stays until dismissed. Under reduced
 * motion there is no fade (the token is 0 ms there): the ready row stays shown, then goes at once,
 * never an invisible row holding its space.
 */
export function dictationJobVisibility(
  job: DictationJob,
  now: number,
  reducedMotion = false,
): DictationJobVisibility {
  if (job.dismissed) return "hidden";
  if (job.state !== "ready" || job.settledAt === null) return "shown";
  const age = now - job.settledAt;
  if (age >= DICTATION_READY_MS) return "hidden";
  return !reducedMotion && age >= DICTATION_READY_MS - DICTATION_FADE_MS ? "fading" : "shown";
}

/**
 * The milliseconds until some entry's visibility changes next (a ready one fading, then going;
 * only going under reduced motion), or null.
 */
export function nextDictationJobChange(
  jobs: readonly DictationJob[],
  now: number,
  reducedMotion = false,
): number | null {
  const changes = reducedMotion
    ? [DICTATION_READY_MS]
    : [DICTATION_READY_MS - DICTATION_FADE_MS, DICTATION_READY_MS];
  let next: number | null = null;
  for (const job of jobs) {
    if (job.dismissed || job.state !== "ready" || job.settledAt === null) continue;
    for (const at of changes) {
      const wait = job.settledAt + at - now;
      if (wait > 0 && (next === null || wait < next)) next = wait;
    }
  }
  return next;
}

/**
 * The whole percent to show, only while downloading and only when the browser reported progress;
 * null means an indeterminate bar (never a made-up number).
 */
export function dictationPercent(job: DictationJob): number | null {
  if (job.state !== "downloading" || job.progress === null) return null;
  return Math.round(job.progress * 100);
}

export interface SpeechPackEnv {
  /** The browser's pack check and fetch; null = no on-device recognition, so no microphone. */
  packs: OnDeviceSpeechPacks | null;
  /** Save-Data is on: never fetch a pack ahead of time (a press still can). */
  saveData: boolean;
  /** The clock for a job entry's settle time; `Date.now` when absent. */
  now?: () => number;
}

/** The env from the browser's globals: packs only where recognition can stay on the device. */
export function speechPacksEnv(g: unknown, nav: unknown): SpeechPackEnv {
  return { packs: onDeviceSpeech(g) ? onDeviceSpeechPacks(g) : null, saveData: saveDataOn(nav) };
}

/**
 * The language packs dictation needs, got ready before the microphone is pressed. `prepare` checks
 * each language once and quietly fetches a missing one (not with Save-Data on). A quiet fetch the
 * browser refuses without a user gesture waits for `interact`, the first click, key or focus in
 * the assistant. `fetchNow` is the press on a language that is not ready. One fetch per language
 * at a time; every call keeps `processLocally`.
 *
 * Each download is also a job entry (`jobs()`): queued while it waits for a gesture,
 * downloading, then ready, failed (`onFailure` hears it; `retry` runs the fetch again) or not
 * supported. A language already on the device never gets an entry. `dismiss` hides an entry
 * and leaves its download running; the next download of that language shows it again.
 */
export class SpeechPacks {
  readonly #env: SpeechPackEnv;
  readonly #status = new Map<string, PackStatus>();
  readonly #checks = new Map<string, Promise<PackStatus>>();
  readonly #installs = new Map<string, Promise<boolean>>();
  readonly #listeners = new Set<() => void>();
  readonly #jobs = new Map<string, DictationJob>();
  #jobList: readonly DictationJob[] = [];
  readonly #failures = new Set<(tag: string) => void>();

  constructor(env: SpeechPackEnv) {
    this.#env = env;
  }

  status(tag: string): PackStatus {
    return this.#status.get(tag) ?? "checking";
  }

  /** Every language's job entry, in the order they started; the same array until one changes. */
  jobs(): readonly DictationJob[] {
    return this.#jobList;
  }

  /** Hide a language's entry; its download carries on and its status still reaches the mic. */
  dismiss(tag: string): void {
    if (this.#jobs.has(tag)) this.#job(tag, { dismissed: true });
  }

  /** "Retry" on a failed download (the press is the gesture); the entry shows again. */
  retry(tag: string): Promise<boolean> {
    if (this.#jobs.has(tag)) this.#job(tag, { dismissed: false });
    return this.#install(tag, "gesture");
  }

  /** Called with the language whenever a download fails (the failure toast). */
  readonly onFailure = (listener: (tag: string) => void): (() => void) => {
    this.#failures.add(listener);
    return () => {
      this.#failures.delete(listener);
    };
  };

  /** For `useSyncExternalStore`: called after every status or job entry change. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Check each language and fetch the missing ones quietly. Known languages are left alone. */
  async prepare(tags: readonly string[]): Promise<void> {
    await Promise.all(
      tags.map(async (tag) => {
        const status = await this.#check(tag);
        // A pack the browser is already fetching costs nothing more to wait for.
        if (status === "downloading" || (status === "downloadable" && !this.#env.saveData))
          await this.#install(tag, "quiet");
      }),
    );
  }

  /** The first interaction in the assistant: run the fetches that waited for a gesture. */
  async interact(): Promise<void> {
    const waiting = [...this.#status].filter(([, s]) => s === "needsGesture");
    await Promise.all(waiting.map(([tag]) => this.#install(tag, "gesture")));
  }

  /** The press on a language that is not ready: fetch it now (the press is the gesture). */
  fetchNow(tag: string): Promise<boolean> {
    return this.#install(tag, "gesture");
  }

  /** Set a language's status and, with `job`, its entry; listeners hear one change. */
  #set(tag: string, status: PackStatus, job?: JobPatch) {
    const changed = this.#status.get(tag) !== status;
    if (changed) this.#status.set(tag, status);
    if (job) this.#writeJob(tag, job);
    if (changed || job) this.#notify();
  }

  /** Change only a language's entry. */
  #job(tag: string, patch: JobPatch) {
    this.#writeJob(tag, patch);
    this.#notify();
  }

  #notify() {
    for (const listener of this.#listeners) listener();
  }

  #now(): number {
    return this.#env.now ? this.#env.now() : Date.now();
  }

  /** Create or change a language's entry; a settled state stamps its time. */
  #writeJob(tag: string, patch: JobPatch) {
    const before: DictationJob = this.#jobs.get(tag) ?? {
      tag,
      state: "queued",
      progress: null,
      dismissed: false,
      settledAt: null,
    };
    const next: DictationJob = { ...before, ...patch, tag };
    if (patch.state !== undefined) next.settledAt = dictationJobRunning(next) ? null : this.#now();
    this.#jobs.set(tag, next);
    this.#jobList = [...this.#jobs.values()];
  }

  #check(tag: string): Promise<PackStatus> {
    const known = this.#status.get(tag);
    if (known && known !== "checking") return Promise.resolve(known);
    const running = this.#checks.get(tag);
    if (running) return running;
    const packs = this.#env.packs;
    const check = (async () => {
      const answer = packs
        ? await packs.available(speechOptions(tag)).catch(() => undefined)
        : undefined;
      // A fetch that started meanwhile keeps its own status.
      if (this.status(tag) === "checking") {
        const status = packStatus(answer, !!packs?.install);
        // Only a browser that can check packs says "not supported" in an entry; one without
        // on-device recognition simply shows no microphone.
        this.#set(
          tag,
          status,
          status === "unsupported" && packs ? { state: "unsupported" } : undefined,
        );
      }
      return this.status(tag);
    })();
    this.#checks.set(tag, check);
    return check;
  }

  #install(tag: string, how: "quiet" | "gesture"): Promise<boolean> {
    const running = this.#installs.get(tag);
    if (running) return running;
    const status = this.status(tag);
    const install = this.#env.packs?.install;
    if (status === "ready") return Promise.resolve(true);
    if (!install || status === "unsupported" || status === "checking")
      return Promise.resolve(false);
    // A new download (a press after a failure, say) shows its entry again if it was hidden.
    this.#set(tag, "downloading", { state: "downloading", progress: null, dismissed: false });
    const onProgress = (fraction: number) => {
      if (this.#jobs.get(tag)?.state === "downloading") this.#job(tag, { progress: fraction });
    };
    const job = (async () => {
      let next: PackStatus;
      try {
        const done = await install(speechOptions(tag), onProgress);
        // A quiet fetch the browser turned down may have wanted a gesture: one more try on the
        // first interaction. A turned-down press leaves the pack for the next press.
        next = done !== false ? "ready" : how === "quiet" ? "needsGesture" : "downloadable";
      } catch (e) {
        next = errorNamed(e, "NotAllowedError")
          ? "needsGesture"
          : errorNamed(e, "NotSupportedError")
            ? "unsupported"
            : "downloadable";
      }
      this.#installs.delete(tag);
      const state = installedJobState(next);
      this.#set(tag, next, { state, progress: null });
      if (state === "failed") for (const listener of this.#failures) listener(tag);
      return next === "ready";
    })();
    this.#installs.set(tag, job);
    return job;
  }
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
