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

import enFlags from "../../../assets/lang/en/flags.json";
import enSessions from "../../../assets/lang/en/sessions.json";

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
  | NamespaceKeys<typeof enSessions, "ops.sessions">;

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

/** Every ops namespace with moved words. */
const OPS_NAMESPACES: readonly OpsNamespace[] = [FLAGS, SESSIONS];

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
