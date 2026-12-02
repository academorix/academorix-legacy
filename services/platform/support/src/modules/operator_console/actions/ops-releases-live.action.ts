// Academorix file contract:
// Purpose: ops releases live action, part of the operator_console module.
// Boundary: what ops-releases-live.action declares and nothing the rest of the operator_console module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { createPrivateKey, sign } from "node:crypto";

import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { envConfig, hostSetFor, previewNumber, type HostSet } from "#lib/env-config";
import { guard } from "#lib/errors";
import { operatorFor } from "../../support/actions/operator-console.action";
import {
  appStoreConnectKey,
  cloudflareWorkersReadToken,
  expoReadToken,
  playServiceAccountKey,
} from "../../support_chat/services/secrets.service";
import type {
  OperatorLiveReleaseEntryWire,
  OperatorLiveReleaseSourceWire,
  OperatorLiveReleaseSource,
} from "../../support/functions/wire.function";

/*
 * Ops → Releases, "Live now" (ACA-2433): what is actually live, read-only, next to the hand-set
 * release policy (ops-platform.ts). Four sources, each read server-side with an owner-provided
 * credential that never leaves this file (never returned, logged or cached on a client):
 *
 *   app_store  App Store Connect API (`AppStoreConnectApiKey`): the version + build on sale and the
 *              newest version past it with its review state.
 *   play       Play Developer API (`PlayServiceAccountKey`): every track's releases (version name,
 *              version codes, release status). The Developer API exposes no review state; a
 *              release still in review shows as its release status (draft / inProgress).
 *   web        Cloudflare Workers API (`CloudflareWorkersReadToken`): the console's and the
 *              landing's active deployment for this environment (version id, tag, message, time).
 *   eas        EAS (Expo GraphQL, `ExpoAccessToken`): the newest update per channel and runtime.
 *
 * Unset credential = `not_connected`; a provider error or timeout = `unavailable` (logged with the
 * provider and HTTP status only). Answers are cached in this process for a few minutes. Nothing
 * here changes the policy: "Set minimum to the live version" only pre-fills the operator's form,
 * which still needs a reason and the second factor (setOperatorRelease).
 */

/** The store app (app.json `ios.bundleIdentifier` / `android.package`); public ids, not secrets. */
const BUNDLE_ID = "app.academorix.mobile";
const PLAY_PACKAGE = "app.academorix.mobile";
/** The EAS project (app.json `extra.eas.projectId`). */
const EAS_PROJECT_ID = "87186970-dd0a-46c3-9e24-eefae491db46";
/** Cloudflare account "Academorix" (apps/academorix/console/wrangler.jsonc `account_id`; an id, not a secret). */
const CLOUDFLARE_ACCOUNT_ID = "8c6048c0174bc3ae148c88792e7db5a9";

const TIMEOUT_MS = 8000;
const OK_TTL_MS = 5 * 60_000;
const FAIL_TTL_MS = 60_000;
/** Provider free text (a release note, a commit message) is cut to this. */
const DETAIL_MAX = 120;

// --- The endpoint -------------------------------------------------------------------------------

export const operatorLiveReleases = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/releases/live",
  },
  async (): Promise<{ sources: OperatorLiveReleaseSourceWire[] }> =>
    guard(async () => {
      await operatorFor(false);
      const sources = await Promise.all(
        (Object.keys(READERS) as OperatorLiveReleaseSource[]).map((s) => cached(s)),
      );
      return { sources };
    }),
);

// --- Cache + dispatch ---------------------------------------------------------------------------

type Reader = () => Promise<
  Pick<OperatorLiveReleaseSourceWire, "entries" | "liveVersion"> | "not_connected"
>;

const PLATFORM: Record<OperatorLiveReleaseSource, OperatorLiveReleaseSourceWire["platform"]> = {
  app_store: "ios",
  play: "android",
  web: "web",
  eas: null,
};

const READERS: Record<OperatorLiveReleaseSource, Reader> = {
  app_store: readAppStore,
  play: readPlay,
  web: readWeb,
  eas: readEas,
};

const cache = new Map<
  OperatorLiveReleaseSource,
  { until: number; value: OperatorLiveReleaseSourceWire }
>();

async function cached(source: OperatorLiveReleaseSource): Promise<OperatorLiveReleaseSourceWire> {
  const hit = cache.get(source);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await readSource(source);
  if (value.state !== "not_connected")
    cache.set(source, {
      until: Date.now() + (value.state === "ok" ? OK_TTL_MS : FAIL_TTL_MS),
      value,
    });
  return value;
}

async function readSource(
  source: OperatorLiveReleaseSource,
): Promise<OperatorLiveReleaseSourceWire> {
  const base = { source, platform: PLATFORM[source], checkedAt: new Date().toISOString() };
  try {
    const r = await READERS[source]();
    if (r === "not_connected")
      return { ...base, state: "not_connected", liveVersion: null, entries: [] };
    return { ...base, state: "ok", ...r };
  } catch (e) {
    warn("support: live release read failed", {
      source,
      status: e instanceof ProviderError ? e.status : null,
      error: e instanceof ProviderError ? e.message : e instanceof Error ? e.name : "unknown",
    });
    return { ...base, state: "unavailable", liveVersion: null, entries: [] };
  }
}

/** A provider answered with a non-2xx status (the body is never logged: it may echo a token). */
class ProviderError extends Error {
  constructor(
    readonly provider: string,
    readonly status: number,
  ) {
    super(`${provider} answered ${status}`);
    this.name = "ProviderError";
  }
}

async function getJson(
  provider: string,
  url: string,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new ProviderError(provider, r.status);
  return (await r.json()) as Record<string, unknown>;
}

// --- Pure helpers (exported for tests) ----------------------------------------------------------

const asObj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const asStr = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Provider free text, one line, cut to DETAIL_MAX characters. */
export function clip(s: string | null): string | null {
  if (!s) return null;
  const line = s.replace(/\s+/g, " ").trim();
  return line.length > DETAIL_MAX ? `${line.slice(0, DETAIL_MAX - 1)}…` : line || null;
}

/** The first dotted version in a string ("1.4.0 (52)" → "1.4.0"), or null. */
export function dottedVersion(s: string | null): string | null {
  const m = s ? /\d+\.\d+(?:\.\d+)?/.exec(s) : null;
  return m ? m[0] : null;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** A signed JWT (ES256 for App Store Connect, RS256 for a Google service account). */
export function signJwt(
  alg: "ES256" | "RS256",
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  privateKeyPem: string,
): string {
  const input = `${b64url(JSON.stringify({ alg, typ: "JWT", ...header }))}.${b64url(JSON.stringify(claims))}`;
  const key = createPrivateKey(privateKeyPem.replace(/\\n/g, "\n"));
  const sig =
    alg === "ES256"
      ? sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" })
      : sign("sha256", Buffer.from(input), key);
  return `${input}.${b64url(sig)}`;
}

/** A JSON credential secret, or null when it is not valid JSON with the named string fields. */
export function parseCredential<K extends string>(
  raw: string | undefined,
  fields: readonly K[],
): Record<K, string> | null {
  if (!raw) return null;
  try {
    const o = asObj(JSON.parse(raw));
    const out = {} as Record<K, string>;
    for (const f of fields) {
      const v = asStr(o[f]);
      if (!v) return null;
      out[f] = v;
    }
    return out;
  } catch {
    return null;
  }
}

// --- App Store Connect --------------------------------------------------------------------------

/** States after which a version is no longer the one on sale or in flight. */
const ASC_GONE = new Set([
  "REPLACED_WITH_NEW_VERSION",
  "REMOVED_FROM_SALE",
  "DEVELOPER_REMOVED_FROM_SALE",
]);
const ASC_LIVE = new Set(["READY_FOR_SALE", "READY_FOR_DISTRIBUTION"]);

interface AscVersion {
  version: string | null;
  build: string | null;
  state: string | null;
  createdAt: string | null;
}

/** Pure: the on-sale version and the newest version after it (in review or being prepared). */
export function pickAppStoreVersions(body: Record<string, unknown>): {
  live: AscVersion | null;
  pending: AscVersion | null;
} {
  const builds = new Map<string, string | null>();
  for (const inc of asArr(body.included)) {
    const o = asObj(inc);
    if (o.type === "builds" && typeof o.id === "string")
      builds.set(o.id, asStr(asObj(o.attributes).version));
  }
  const versions: AscVersion[] = asArr(body.data).map((d) => {
    const o = asObj(d);
    const a = asObj(o.attributes);
    const buildId = asStr(asObj(asObj(asObj(o.relationships).build).data).id);
    return {
      version: asStr(a.versionString),
      build: buildId ? (builds.get(buildId) ?? null) : null,
      state: asStr(a.appVersionState) ?? asStr(a.appStoreState),
      createdAt: asStr(a.createdDate),
    };
  });
  versions.sort((x, y) => (y.createdAt ?? "").localeCompare(x.createdAt ?? ""));
  const live = versions.find((v) => v.state && ASC_LIVE.has(v.state)) ?? null;
  const pending =
    versions.find(
      (v) =>
        v !== live &&
        !(v.state && (ASC_GONE.has(v.state) || ASC_LIVE.has(v.state))) &&
        (!live || (v.createdAt ?? "") > (live.createdAt ?? "")),
    ) ?? null;
  return { live, pending };
}

async function readAppStore(): ReturnType<Reader> {
  const cred = parseCredential(appStoreConnectKey(), ["issuerId", "keyId", "privateKey"]);
  if (!cred) return "not_connected";
  const now = Math.floor(Date.now() / 1000);
  const token = signJwt(
    "ES256",
    { kid: cred.keyId },
    { iss: cred.issuerId, iat: now, exp: now + 600, aud: "appstoreconnect-v1" },
    cred.privateKey,
  );
  const headers = { authorization: `Bearer ${token}` };
  const base = "https://api.appstoreconnect.apple.com/v1";
  const apps = await getJson(
    "app_store",
    `${base}/apps?filter[bundleId]=${encodeURIComponent(BUNDLE_ID)}&limit=1`,
    { headers },
  );
  const appId = asStr(asObj(asArr(apps.data)[0]).id);
  if (!appId) return { liveVersion: null, entries: [] };
  const body = await getJson(
    "app_store",
    `${base}/apps/${appId}/appStoreVersions?filter[platform]=IOS&limit=10&include=build` +
      "&fields[appStoreVersions]=versionString,appStoreState,appVersionState,createdDate,build" +
      "&fields[builds]=version",
    { headers },
  );
  const { live, pending } = pickAppStoreVersions(body);
  const entries: OperatorLiveReleaseEntryWire[] = [];
  for (const [kind, v] of [
    ["store_live", live],
    ["store_review", pending],
  ] as const) {
    if (v)
      entries.push({
        kind,
        name: null,
        version: v.version,
        build: v.build,
        status: v.state,
        detail: null,
        platforms: ["ios"],
        at: v.createdAt,
      });
  }
  return { liveVersion: dottedVersion(live?.version ?? null), entries };
}

// --- Google Play --------------------------------------------------------------------------------

const PLAY_TRACK_ORDER = ["production", "beta", "alpha", "internal"];

/** Pure: one entry per track release (production first), and the production version on sale. */
export function playEntries(body: Record<string, unknown>): {
  entries: OperatorLiveReleaseEntryWire[];
  liveVersion: string | null;
} {
  const rank = (t: string) => {
    const i = PLAY_TRACK_ORDER.indexOf(t);
    return i === -1 ? PLAY_TRACK_ORDER.length : i;
  };
  const tracks = asArr(body.tracks)
    .map(asObj)
    .filter((t) => typeof t.track === "string")
    .sort((a, b) => rank(String(a.track)) - rank(String(b.track)));
  const entries: OperatorLiveReleaseEntryWire[] = [];
  let liveVersion: string | null = null;
  for (const t of tracks) {
    for (const rel of asArr(t.releases).map(asObj)) {
      const codes = asArr(rel.versionCodes).filter(
        (c): c is string | number => typeof c === "string" || typeof c === "number",
      );
      const status = asStr(rel.status);
      const name = asStr(rel.name);
      entries.push({
        kind: "play_track",
        name: String(t.track),
        version: name,
        build: codes.length ? codes.map(String).join(", ") : null,
        status,
        detail:
          typeof rel.userFraction === "number" ? `${Math.round(rel.userFraction * 100)}%` : null,
        platforms: ["android"],
        at: null,
      });
      if (t.track === "production" && status === "completed" && !liveVersion)
        liveVersion = dottedVersion(name);
    }
  }
  return { entries, liveVersion };
}

async function readPlay(): ReturnType<Reader> {
  const cred = parseCredential(playServiceAccountKey(), ["client_email", "private_key"]);
  if (!cred) return "not_connected";
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt(
    "RS256",
    {},
    {
      iss: cred.client_email,
      scope: "https://www.googleapis.com/auth/androidpublisher",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 600,
    },
    cred.private_key,
  );
  const tok = await getJson("play", "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
  });
  const access = asStr(tok.access_token);
  if (!access) throw new ProviderError("play", 401);
  const headers = { authorization: `Bearer ${access}` };
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLAY_PACKAGE}/edits`;
  // Tracks are read through a throwaway edit, deleted at once (never committed).
  const edit = await getJson("play", base, { method: "POST", headers });
  const editId = asStr(edit.id);
  if (!editId) throw new ProviderError("play", 502);
  try {
    return playEntries(await getJson("play", `${base}/${editId}/tracks`, { headers }));
  } finally {
    await fetch(`${base}/${editId}`, {
      method: "DELETE",
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => undefined);
  }
}

// --- Web (Cloudflare Workers) -------------------------------------------------------------------

const WORKER_SUFFIX: Record<HostSet, string> = {
  production: "",
  staging: "-staging",
  stagingAws: "-staging-aws",
  dev: "-dev",
  preview: "-preview",
  local: "-dev",
};

/** Pure: this environment's Worker script names (apps/academorix/console + apps/academorix/landing wrangler.jsonc). */
export function webWorkers(hosts: HostSet): { name: "console" | "landing"; script: string }[] {
  const s = WORKER_SUFFIX[hosts];
  return [
    { name: "console", script: `academorix-console${s}` },
    { name: "landing", script: `academorix-web${s}` },
  ];
}

function hostSet(): HostSet {
  const meta = appMeta();
  return hostSetFor(
    envConfig().name,
    meta.environment.name,
    previewNumber(meta.environment.name, meta.apiBaseUrl) !== null,
  );
}

async function readWeb(): ReturnType<Reader> {
  const token = cloudflareWorkersReadToken();
  if (!token) return "not_connected";
  const headers = { authorization: `Bearer ${token}` };
  const base = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/workers/scripts`;
  const entries = await Promise.all(
    webWorkers(hostSet()).map(async (w): Promise<OperatorLiveReleaseEntryWire> => {
      const deps = await getJson("web", `${base}/${w.script}/deployments`, { headers });
      // Newest first; author e-mail is never read.
      const d = asObj(asArr(asObj(deps.result).deployments)[0]);
      const versionId = asStr(asObj(asArr(d.versions)[0]).version_id);
      let tag: string | null = null;
      let message = asStr(asObj(d.annotations)["workers/message"]);
      if (versionId) {
        const v = await getJson("web", `${base}/${w.script}/versions/${versionId}`, { headers });
        const ann = asObj(asObj(v.result).annotations);
        tag = asStr(ann["workers/tag"]);
        message ??= asStr(ann["workers/message"]);
      }
      return {
        kind: "web_worker",
        name: w.name,
        version: tag,
        build: versionId ? versionId.slice(0, 8) : null,
        status: asStr(asObj(d.annotations)["workers/triggered_by"]),
        detail: clip(message),
        platforms: ["web"],
        at: asStr(d.created_on),
      };
    }),
  );
  return { liveVersion: null, entries };
}

// --- EAS Update ---------------------------------------------------------------------------------

const EAS_QUERY = `query LiveUpdates($appId: String!) {
  app {
    byId(appId: $appId) {
      updateChannels(offset: 0, limit: 25) {
        name
        updateBranches(offset: 0, limit: 5) {
          name
          updates(offset: 0, limit: 6) { group runtimeVersion platform message createdAt }
        }
      }
    }
  }
}`;

/** Pure: per channel, the newest update group per runtime version (newest channel activity first). */
export function easEntries(body: Record<string, unknown>): OperatorLiveReleaseEntryWire[] {
  const channels = asArr(asObj(asObj(asObj(asObj(body.data).app).byId)).updateChannels);
  const out: OperatorLiveReleaseEntryWire[] = [];
  for (const c of channels.map(asObj)) {
    const channel = asStr(c.name);
    if (!channel) continue;
    // runtime → newest group on any branch the channel points at
    const byRuntime = new Map<string, OperatorLiveReleaseEntryWire>();
    for (const b of asArr(c.updateBranches).map(asObj)) {
      for (const u of asArr(b.updates).map(asObj)) {
        const runtime = asStr(u.runtimeVersion) ?? "";
        const group = asStr(u.group);
        const at = asStr(u.createdAt);
        const platform = asStr(u.platform);
        const prev = byRuntime.get(runtime);
        if (prev && prev.build === (group ? group.slice(0, 8) : null)) {
          if (platform && !prev.platforms.includes(platform)) prev.platforms.push(platform);
          continue;
        }
        if (prev && (prev.at ?? "") >= (at ?? "")) continue;
        byRuntime.set(runtime, {
          kind: "eas_channel",
          name: channel,
          version: runtime || null,
          build: group ? group.slice(0, 8) : null,
          status: asStr(b.name),
          detail: clip(asStr(u.message)),
          platforms: platform ? [platform] : [],
          at,
        });
      }
    }
    out.push(...byRuntime.values());
  }
  out.sort((x, y) => (y.at ?? "").localeCompare(x.at ?? ""));
  return out;
}

async function readEas(): ReturnType<Reader> {
  const token = expoReadToken();
  if (!token) return "not_connected";
  const body = await getJson("eas", "https://api.expo.dev/graphql", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ query: EAS_QUERY, variables: { appId: EAS_PROJECT_ID } }),
  });
  if (asArr(body.errors).length && !asObj(body.data).app) throw new ProviderError("eas", 502);
  return { liveVersion: null, entries: easEntries(body) };
}
