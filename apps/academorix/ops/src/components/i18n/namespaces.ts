/**
 * The ops console's own locale namespaces (ADR 0084 section 10, ACA-3070, ACA-2554).
 *
 * Ops modules keep words they moved out of the shared flat catalogue in their own namespace
 * (`src/modules/<m>/<id>.locale.ts`, `assets/lang/<locale>/<id>.json`, nested by path). Until the ops wave
 * reads them by typed `<namespace>::<path>` keys, code still names each word by its old dotted key, so this
 * loader adds every namespace back into a language's catalogue under its declaration's `movedFrom` prefix,
 * the way the console's catalogue loader does (apps/academorix/console/src/build/catalog-modules.plugin.ts).
 * English ships in the entry chunk; every other language loads with its flat catalogue. When a namespace
 * joins, its English file joins `OpsMessageKey` and its files join `OPS_NAMESPACES`.
 */
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import enFlags from "../../../assets/lang/en/flags.json" with { type: "json" };
import enSessions from "../../../assets/lang/en/sessions.json" with { type: "json" };
import enSettingsVideo from "../../../assets/lang/en/settings.video.json" with { type: "json" };
import enVideoOps from "../../../assets/lang/en/video.ops.json" with { type: "json" };

/** A namespace file: nested by path, a message at each leaf. */
interface NamespaceWords {
  readonly [segment: string]: string | NamespaceWords;
}

/** The dotted leaf paths of a namespace file nested by path, each under `P.`. */
type NamespaceKeys<T, P extends string> = {
  [K in keyof T & string]: T[K] extends string ? `${P}.${K}` : NamespaceKeys<T[K], `${P}.${K}`>;
}[keyof T & string];

/** Every key the ops console's `t()` accepts: the shared catalogue's and the moved ops namespaces'. */
export type OpsMessageKey =
  | AcademorixMessageKey
  | NamespaceKeys<typeof enFlags, "ops.flags">
  | NamespaceKeys<typeof enSessions, "ops.sessions">
  | NamespaceKeys<typeof enVideoOps, "ops.video">
  | NamespaceKeys<typeof enSettingsVideo, "setting.video.metering">;

/** One ops namespace: its old dotted prefix, its English words and a loader per other language. */
interface OpsNamespace {
  readonly movedFrom: string;
  readonly en: NamespaceWords;
  readonly load: Readonly<Record<string, () => Promise<NamespaceWords>>>;
}

/** `flags` (src/modules/flags/flags.locale.ts). */
const FLAGS: OpsNamespace = {
  movedFrom: "ops.flags",
  en: enFlags,
  load: {
    ar: () => import("../../../assets/lang/ar/flags.json").then((m) => m.default),
    hi: () => import("../../../assets/lang/hi/flags.json").then((m) => m.default),
    ur: () => import("../../../assets/lang/ur/flags.json").then((m) => m.default),
    bn: () => import("../../../assets/lang/bn/flags.json").then((m) => m.default),
    ml: () => import("../../../assets/lang/ml/flags.json").then((m) => m.default),
    fil: () => import("../../../assets/lang/fil/flags.json").then((m) => m.default),
    fa: () => import("../../../assets/lang/fa/flags.json").then((m) => m.default),
    ru: () => import("../../../assets/lang/ru/flags.json").then((m) => m.default),
    "zh-Hans": () => import("../../../assets/lang/zh-Hans/flags.json").then((m) => m.default),
    fr: () => import("../../../assets/lang/fr/flags.json").then((m) => m.default),
    es: () => import("../../../assets/lang/es/flags.json").then((m) => m.default),
    "pt-BR": () => import("../../../assets/lang/pt-BR/flags.json").then((m) => m.default),
    de: () => import("../../../assets/lang/de/flags.json").then((m) => m.default),
    tr: () => import("../../../assets/lang/tr/flags.json").then((m) => m.default),
  },
};

/** `sessions` (src/modules/sessions/sessions.locale.ts, ACA-2638 / ACA-3951): the Support page's sessions words. */
const SESSIONS: OpsNamespace = {
  movedFrom: "ops.sessions",
  en: enSessions,
  load: {
    ar: () => import("../../../assets/lang/ar/sessions.json").then((m) => m.default),
    hi: () => import("../../../assets/lang/hi/sessions.json").then((m) => m.default),
    ur: () => import("../../../assets/lang/ur/sessions.json").then((m) => m.default),
    bn: () => import("../../../assets/lang/bn/sessions.json").then((m) => m.default),
    ml: () => import("../../../assets/lang/ml/sessions.json").then((m) => m.default),
    fil: () => import("../../../assets/lang/fil/sessions.json").then((m) => m.default),
    fa: () => import("../../../assets/lang/fa/sessions.json").then((m) => m.default),
    ru: () => import("../../../assets/lang/ru/sessions.json").then((m) => m.default),
    "zh-Hans": () => import("../../../assets/lang/zh-Hans/sessions.json").then((m) => m.default),
    fr: () => import("../../../assets/lang/fr/sessions.json").then((m) => m.default),
    es: () => import("../../../assets/lang/es/sessions.json").then((m) => m.default),
    "pt-BR": () => import("../../../assets/lang/pt-BR/sessions.json").then((m) => m.default),
    de: () => import("../../../assets/lang/de/sessions.json").then((m) => m.default),
    tr: () => import("../../../assets/lang/tr/sessions.json").then((m) => m.default),
  },
};

/** `video.ops` (src/modules/video/video.ops.locale.ts): the video runs words (ACA-3996). */
const VIDEO_OPS: OpsNamespace = {
  movedFrom: "ops.video",
  en: enVideoOps,
  load: {
    ar: () => import("../../../assets/lang/ar/video.ops.json").then((m) => m.default),
    hi: () => import("../../../assets/lang/hi/video.ops.json").then((m) => m.default),
    ur: () => import("../../../assets/lang/ur/video.ops.json").then((m) => m.default),
    bn: () => import("../../../assets/lang/bn/video.ops.json").then((m) => m.default),
    ml: () => import("../../../assets/lang/ml/video.ops.json").then((m) => m.default),
    fil: () => import("../../../assets/lang/fil/video.ops.json").then((m) => m.default),
    fa: () => import("../../../assets/lang/fa/video.ops.json").then((m) => m.default),
    ru: () => import("../../../assets/lang/ru/video.ops.json").then((m) => m.default),
    "zh-Hans": () => import("../../../assets/lang/zh-Hans/video.ops.json").then((m) => m.default),
    fr: () => import("../../../assets/lang/fr/video.ops.json").then((m) => m.default),
    es: () => import("../../../assets/lang/es/video.ops.json").then((m) => m.default),
    "pt-BR": () => import("../../../assets/lang/pt-BR/video.ops.json").then((m) => m.default),
    de: () => import("../../../assets/lang/de/video.ops.json").then((m) => m.default),
    tr: () => import("../../../assets/lang/tr/video.ops.json").then((m) => m.default),
  },
};

/**
 * `settings.video` (src/modules/settings/settings.video.locale.ts): the operator-only video CPU rate
 * setting's description, drawn on the platform settings screen (ACA-3996). Bengali, Malayalam and
 * Simplified Chinese have no file yet and read the English line.
 */
const SETTINGS_VIDEO: OpsNamespace = {
  movedFrom: "setting.video.metering",
  en: enSettingsVideo,
  load: {
    ar: () => import("../../../assets/lang/ar/settings.video.json").then((m) => m.default),
    hi: () => import("../../../assets/lang/hi/settings.video.json").then((m) => m.default),
    ur: () => import("../../../assets/lang/ur/settings.video.json").then((m) => m.default),
    fil: () => import("../../../assets/lang/fil/settings.video.json").then((m) => m.default),
    fa: () => import("../../../assets/lang/fa/settings.video.json").then((m) => m.default),
    ru: () => import("../../../assets/lang/ru/settings.video.json").then((m) => m.default),
    fr: () => import("../../../assets/lang/fr/settings.video.json").then((m) => m.default),
    es: () => import("../../../assets/lang/es/settings.video.json").then((m) => m.default),
    "pt-BR": () => import("../../../assets/lang/pt-BR/settings.video.json").then((m) => m.default),
    de: () => import("../../../assets/lang/de/settings.video.json").then((m) => m.default),
    tr: () => import("../../../assets/lang/tr/settings.video.json").then((m) => m.default),
  },
};

/** Every ops namespace with moved words. */
const OPS_NAMESPACES: readonly OpsNamespace[] = [FLAGS, SESSIONS, VIDEO_OPS, SETTINGS_VIDEO];

/** The leaves of a namespace file, each under `prefix.`: `{ "ops.flags.athleteDataNeverFollows": "…" }`. */
function flattenUnder(
  value: string | NamespaceWords,
  prefix: string,
  out: Record<string, string>,
): Record<string, string> {
  if (typeof value === "string") out[prefix] = value;
  else for (const [k, v] of Object.entries(value)) flattenUnder(v, `${prefix}.${k}`, out);
  return out;
}

/** English: the flat catalogue plus every namespace's English words under their old keys. */
export function withOpsEnglish(flat: Record<string, string>): Record<string, string> {
  const out = { ...flat };
  for (const n of OPS_NAMESPACES) flattenUnder(n.en, n.movedFrom, out);
  return out;
}

/** Another language: its flat catalogue plus the namespaces' words it has (a missing one falls back to English). */
export async function withOpsWords(
  lang: string,
  flat: Record<string, string>,
): Promise<Record<string, string>> {
  const out = { ...flat };
  const files = await Promise.all(OPS_NAMESPACES.map((n) => n.load[lang]?.() ?? null));
  OPS_NAMESPACES.forEach((n, i) => {
    const words = files[i];
    if (words) flattenUnder(words, n.movedFrom, out);
  });
  return out;
}
