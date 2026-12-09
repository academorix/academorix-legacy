#!/usr/bin/env node
/**
 * Store disclosures match the build (ACA-2563, Legal v2.2 T17).
 *
 * The App Store and Play answers live in `apps/academorix/mobile/src/content/store/app-privacy.md` and
 * `apps/academorix/mobile/src/content/store/play-console.md`; a person types them into App Store Connect and the Play
 * Console by hand. This script reads the facts those answers depend on from the build's own
 * sources and fails when an answer no longer matches them:
 *
 *   - the store version (`app.json` `version`, `store.config.json` `apple.version`);
 *   - the Android permissions the app asks for and the ones it blocks (`app.json`);
 *   - the Apple age-rating advisory (`store.config.json` `apple.advisory`);
 *   - which modules are on in production (`MODULE_FLAGS` `pilot` in `flags.ts`): messaging,
 *     community, marketing, wearables, medical records, payments;
 *   - where Academorix AI runs in production (`ai.provider.*`, `ai.bedrock.region`,
 *     `ai.anthropic.inferenceGeo`) and whether video AI is on (`ai.video.*`);
 *   - that the mobile build refuses a live Stripe key (`apps/academorix/mobile/src/functions/stripe.function.ts`);
 *   - the youngest own-login age (`minor.ownLogin.minAge` `min`) and the under-13 legal gate.
 *
 *   pnpm academorix mobile store-disclosures              check (exit 1 on drift)
 *   pnpm academorix mobile store-disclosures --write      rewrite the generated facts table in APP-PRIVACY.md
 *   node packages/academorix/cli/src/core/scripts/deploy/store-disclosures.mjs --manifest <merged AndroidManifest.xml>
 *       compare a release build's merged manifest with the declared permissions
 *
 * Reads source files only; no network, no personal data.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The build sources the facts come from and the two answer documents, from the repository root. */
export const PATHS = Object.freeze({
  appJson: "apps/academorix/mobile/app.json",
  storeConfig: "apps/academorix/mobile/store.config.json",
  flags: "packages/academorix/api/src/core/flags.ts",
  stripe: "apps/academorix/mobile/src/functions/stripe.function.ts",
  settings: "packages/academorix/api/src/core/generated/settings.ts",
  legalGates: "packages/academorix/domain/src/core/platform/legal-gates.ts",
  appPrivacy: "apps/academorix/mobile/src/content/store/app-privacy.md",
  playConsole: "apps/academorix/mobile/src/content/store/play-console.md",
});

/** The modules whose production state changes a store answer. */
export const MODULES = Object.freeze([
  "messages",
  "community",
  "marketing",
  "wearables",
  "medicalRecords",
  "payments",
]);

/** The AI flags whose production value changes a store answer. */
export const AI_FLAGS = Object.freeze({
  bedrock: "ai.provider.bedrock",
  defaultProvider: "ai.provider.default",
  bedrockRegion: "ai.bedrock.region",
  anthropicGeo: "ai.anthropic.inferenceGeo",
  threads: "ai.threads",
  videoSummaries: "ai.video.summaries",
  videoAsk: "ai.video.ask",
});

/**
 * Where each allow-listed Bedrock Region (and the Claude API geography) processes data. Every cloud
 * region the region model can make a cell's ACTIVE region (ACA-3982: the data regions', the interim
 * entries' and the staging place's `cloudRegion` in packages/academorix/domain data-regions.ts) has
 * its entry, so a Region that follows the active region always names its country; a test reads the
 * model's regions and holds this map to them. A lookup, never a default region.
 */
export const REGION_COUNTRY = Object.freeze({
  "eu-north-1": "Sweden",
  "eu-west-1": "Ireland",
  "eu-central-1": "Germany",
  "eu-south-1": "Italy",
  "eu-hel-1": "Finland",
  "eu-west-3": "France",
  "me-central-1": "United Arab Emirates",
  "me-south-1": "Bahrain",
  "us-east-1": "United States",
  "us-east-2": "United States",
  "us-west-2": "United States",
  us: "United States",
});

/**
 * Android permissions Play treats as sensitive or that a Families or Data safety answer depends on.
 * A merged release manifest may carry one only when `app.json` declares it.
 */
export const SENSITIVE_PERMISSIONS = Object.freeze([
  "ACCESS_FINE_LOCATION",
  "ACCESS_COARSE_LOCATION",
  "ACCESS_BACKGROUND_LOCATION",
  "READ_CONTACTS",
  "WRITE_CONTACTS",
  "GET_ACCOUNTS",
  "READ_SMS",
  "SEND_SMS",
  "RECEIVE_SMS",
  "READ_CALL_LOG",
  "READ_PHONE_STATE",
  "READ_PHONE_NUMBERS",
  "READ_EXTERNAL_STORAGE",
  "WRITE_EXTERNAL_STORAGE",
  "MANAGE_EXTERNAL_STORAGE",
  "READ_MEDIA_IMAGES",
  "READ_MEDIA_VIDEO",
  "READ_MEDIA_AUDIO",
  "QUERY_ALL_PACKAGES",
  "BODY_SENSORS",
  "ACTIVITY_RECOGNITION",
  "SYSTEM_ALERT_WINDOW",
  "REQUEST_INSTALL_PACKAGES",
  "CAMERA",
  "RECORD_AUDIO",
  "READ_CALENDAR",
  "WRITE_CALENDAR",
  "AD_ID",
  "FOREGROUND_SERVICE",
  "FOREGROUND_SERVICE_MEDIA_PLAYBACK",
]);

const FACTS_BEGIN =
  "<!-- store-disclosures:facts:begin (generated: pnpm academorix mobile store-disclosures --write) -->";
const FACTS_END = "<!-- store-disclosures:facts:end -->";

/**
 * The short name of an Android permission.
 *
 * @param {string} name - `android.permission.CAMERA` or `com.google.android.gms.permission.AD_ID`.
 * @returns {string} `CAMERA` or `AD_ID`.
 */
export const shortPermission = (name) => String(name).split(".").pop() ?? "";

/**
 * The text of one top-level entry of an object literal (`  key: {` or `  "key": …`) up to the
 * entry's closing line, or null.
 *
 * @param {string} src - The TypeScript source.
 * @param {string} key - The entry's key, unquoted.
 * @returns {string | null} The entry's text.
 */
export function entryText(src, key) {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = new RegExp(`^  (?:"${esc}"|${esc}): `, "m").exec(src);
  if (!start) return null;
  const rest = src.slice(start.index);
  const firstLine = rest.slice(0, rest.indexOf("\n") + 1 || rest.length);
  if (!/\{\s*$/.test(firstLine)) return firstLine;
  const end = /^ {2}\},?$/m.exec(rest);
  return end ? rest.slice(0, end.index + end[0].length) : null;
}

/**
 * A module's production state: `pilot` in `MODULE_FLAGS`.
 *
 * @param {string} flagsSrc - `flags.ts`.
 * @param {string} key - The module key.
 * @returns {boolean | null} On in production, or null when not found.
 */
export function moduleProduction(flagsSrc, key) {
  const block = entryText(flagsSrc, key);
  const m = block && /\bpilot:\s*(true|false)/.exec(block);
  return m ? m[1] === "true" : null;
}

/**
 * A capability flag's production default, from its definition or its helper
 * (`onFromLaunch` on, `onInStagingOnly` / `offEverywhere` off).
 *
 * @param {string} flagsSrc - `flags.ts`.
 * @param {string} key - The flag key, such as `ai.bedrock.region`.
 * @returns {boolean | string | null} The production value, or null when not found.
 */
export function capabilityProduction(flagsSrc, key) {
  const block = entryText(flagsSrc, key);
  if (!block) return null;
  if (/:\s*onFromLaunch\(/.test(block)) return true;
  if (/:\s*(onInStagingOnly|offEverywhere)\(/.test(block)) return false;
  const m = /\bdefault:\s*\{[^}]*\bproduction:\s*("[^"]*"|true|false)/.exec(block);
  if (!m) return null;
  return m[1] === "true" ? true : m[1] === "false" ? false : m[1].slice(1, -1);
}

/**
 * Reads the facts the store answers depend on.
 *
 * @param {(path: string) => string | null} read - Reads a repository file (null when missing).
 * @returns {{ facts: object, problems: string[] }} The facts, and anything that could not be read.
 */
export function readBuildFacts(read) {
  const problems = [];
  const json = (p) => {
    const text = read(p);
    if (text === null) return (problems.push(`${p}: missing`), null);
    try {
      return JSON.parse(text);
    } catch {
      return (problems.push(`${p}: not JSON`), null);
    }
  };
  const text = (p) => read(p) ?? (problems.push(`${p}: missing`), "");
  const expo = json(PATHS.appJson)?.expo ?? {};
  const apple = json(PATHS.storeConfig)?.apple ?? {};
  const flags = text(PATHS.flags);
  const stripe = text(PATHS.stripe);
  const settings = text(PATHS.settings);
  const gates = text(PATHS.legalGates);

  const modules = {};
  for (const key of MODULES) {
    modules[key] = moduleProduction(flags, key);
    if (modules[key] === null) problems.push(`${PATHS.flags}: module ${key} not found`);
  }
  const ai = {};
  for (const [name, key] of Object.entries(AI_FLAGS)) {
    ai[name] = capabilityProduction(flags, key);
    if (ai[name] === null) problems.push(`${PATHS.flags}: ${key} has no production default`);
  }
  // The catalogue entry (`formMeta("minor.ownLogin.minAge", { … "min": 13 … })`), not the type union.
  const minAge = /formMeta\("minor\.ownLogin\.minAge",[^)]*?"min": (\d+)/.exec(settings);
  if (!minAge) problems.push(`${PATHS.settings}: minor.ownLogin.minAge min not found`);
  const advisory = apple.advisory ?? {};
  const facts = {
    version: { app: expo.version ?? null, store: apple.version ?? null },
    android: {
      permissions: (expo.android?.permissions ?? []).map(shortPermission),
      blocked: (expo.android?.blockedPermissions ?? []).map(shortPermission),
    },
    advisory: {
      kidsAgeBand: advisory.kidsAgeBand ?? null,
      medicalOrTreatmentInformation: advisory.medicalOrTreatmentInformation ?? null,
      unrestrictedWebAccess: advisory.unrestrictedWebAccess ?? null,
      gambling: advisory.gambling ?? null,
    },
    modules,
    ai,
    payments: {
      liveKeyRefused:
        /startsWith\("pk_test_"\)/.test(stripe) &&
        // the live prefix is built at runtime so no source line is key-shaped for the secret scan
        stripe.includes(["pk", "live", ""].join("_")),
    },
    minors: {
      ownLoginMinAge: minAge ? Number(minAge[1]) : null,
      under13Gate:
        gates.includes('"legal.gates.under13Accounts"') &&
        /return !isProductionEnvironment\(/.test(gates),
    },
  };
  return { facts, problems };
}

const onOff = (v) => (v === true ? "on" : v === false ? "off" : "unknown");
const place = (code) => (REGION_COUNTRY[code] ? `${code} (${REGION_COUNTRY[code]})` : `${code}`);

/**
 * The generated facts table for APP-PRIVACY.md.
 *
 * @param {ReturnType<typeof readBuildFacts>["facts"]} f - The facts.
 * @returns {string} The Markdown block, markers included.
 */
export function factsBlock(f) {
  const rows = [
    ["Store version", `${f.version.store} (\`app.json\` ${f.version.app})`],
    ["Android permissions", f.android.permissions.map((p) => `\`${p}\``).join(", ")],
    ["Android blocked permissions", f.android.blocked.map((p) => `\`${p}\``).join(", ")],
    [
      "Apple advisory",
      `kidsAgeBand ${f.advisory.kidsAgeBand}, medical ${f.advisory.medicalOrTreatmentInformation}, ` +
        `unrestricted web ${f.advisory.unrestrictedWebAccess}, gambling ${f.advisory.gambling}`,
    ],
    ...MODULES.map((m) => [`Module \`${m}\` in production`, onOff(f.modules[m])]),
    ["Amazon Bedrock in production", onOff(f.ai.bedrock)],
    ["AI platform default provider", String(f.ai.defaultProvider)],
    ["Bedrock Region", place(f.ai.bedrockRegion)],
    ["Claude API inference geography", place(f.ai.anthropicGeo)],
    ["Saved AI conversations (`ai.threads`)", onOff(f.ai.threads)],
    [
      "Video AI (`ai.video.summaries`, `ai.video.ask`)",
      `${onOff(f.ai.videoSummaries)}, ${onOff(f.ai.videoAsk)}`,
    ],
    ["Mobile refuses a live Stripe key", f.payments.liveKeyRefused ? "yes" : "no"],
    ["Youngest own login (`minor.ownLogin.minAge` min)", String(f.minors.ownLoginMinAge)],
    ["Under-13 profiles gate closed in production by default", f.minors.under13Gate ? "yes" : "no"],
  ];
  return [
    FACTS_BEGIN,
    "| Build fact | Value |",
    "| --- | --- |",
    ...rows.map(([k, v]) => `| ${k} | ${v} |`),
    FACTS_END,
  ].join("\n");
}

/**
 * Replaces the generated facts block in a document.
 *
 * @param {string} doc - The document.
 * @param {string} block - The new block.
 * @returns {string | null} The new document, or null when the markers are missing.
 */
export function withFactsBlock(doc, block) {
  const a = doc.indexOf(FACTS_BEGIN);
  const b = doc.indexOf(FACTS_END);
  if (a < 0 || b < a) return null;
  return doc.slice(0, a) + block + doc.slice(b + FACTS_END.length);
}

/**
 * The cells of the first Markdown table row whose first cell contains `label`.
 *
 * @param {string} doc - The document.
 * @param {string} label - Text in the first cell.
 * @returns {string[] | null} The trimmed cells, or null.
 */
export function tableRow(doc, label) {
  for (const line of doc.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells[0]?.includes(label)) return cells;
  }
  return null;
}

/**
 * The text of a numbered section (`## <n>. `), up to the next `## ` heading.
 *
 * @param {string} doc - The document.
 * @param {number | string} number - The section number, such as 12.
 * @returns {string} The section's text, or "" when it is missing.
 */
export function section(doc, number) {
  const start = doc.indexOf(`\n## ${number}. `);
  if (start < 0) return "";
  const next = doc.indexOf("\n## ", start + 1);
  return doc.slice(start, next < 0 ? doc.length : next);
}

const yes = (cell) => /^\**Yes\b/.test(cell ?? "");
const no = (cell) => /^\**No\b/.test(cell ?? "");

/**
 * Checks the two answer documents against the facts.
 *
 * @param {ReturnType<typeof readBuildFacts>["facts"]} f - The facts.
 * @param {{ appPrivacy: string, playConsole: string }} docs - The documents.
 * @returns {string[]} One line per answer that no longer matches the build.
 */
export function disclosureDrift(f, { appPrivacy: ios, playConsole: play }) {
  const out = [];
  const A = "APP-PRIVACY.md";
  const P = "PLAY-CONSOLE.md";
  const need = (ok, msg) => ok || out.push(msg);

  if (f.version.app !== f.version.store)
    out.push(
      `app.json version ${f.version.app} != store.config.json apple.version ${f.version.store}`,
    );
  for (const [name, doc] of [
    [A, ios],
    [P, play],
  ]) {
    const v = /for version \*\*([\d.]+)\*\*/.exec(doc)?.[1];
    need(
      v === f.version.store,
      `${name}: says version ${v ?? "(none)"}, the build is ${f.version.store}`,
    );
  }

  const s12 = section(play, 12);
  // `CAMERA` or the full name `com.google.android.gms.permission.AD_ID`.
  const named = (p) => `[\`.]${p}\``;
  for (const p of [...f.android.permissions, ...f.android.blocked])
    need(
      new RegExp(named(p)).test(s12),
      `${P} section 12: permission ${p} (app.json) is not listed`,
    );
  for (const p of f.android.blocked)
    need(
      new RegExp(`${named(p)}[^\\n]*\\*\\*Blocked\\*\\*`).test(s12),
      `${P} section 12: ${p} is blocked in app.json but not marked Blocked`,
    );

  const fitness = tableRow(ios, "Health & Fitness → Fitness")?.[1];
  need(
    f.modules.wearables ? yes(fitness) : no(fitness),
    `${A}: Fitness must be ${f.modules.wearables ? "Yes" : "No"} (wearables ${onOff(f.modules.wearables)})`,
  );
  const playFitness = tableRow(play, "Fitness info")?.[1];
  need(
    f.modules.wearables ? yes(playFitness) : no(playFitness),
    `${P}: Fitness info must be ${f.modules.wearables ? "Yes" : "No"} (wearables ${onOff(f.modules.wearables)})`,
  );
  if (f.modules.messages) {
    need(
      yes(tableRow(ios, "Emails or Text Messages")?.[1]),
      `${A}: messaging is on: Emails or Text Messages must be Yes`,
    );
    need(
      yes(tableRow(play, "Other in-app messages")?.[1]),
      `${P}: messaging is on: Other in-app messages must be Yes`,
    );
    need(
      /Users can interact or exchange content\?\*\* \*\*Yes\*\*/.test(play),
      `${P} section 4: messaging is on: "Users can interact or exchange content?" must be Yes`,
    );
  }
  if (f.modules.medicalRecords)
    need(
      yes(tableRow(ios, "Health & Fitness → Health")?.[1]),
      `${A}: medical records are on: Health must be Yes`,
    );
  if (f.modules.marketing) {
    for (const t of [
      "Contact Info → Name",
      "Contact Info → Email Address",
      "Contact Info → Phone Number",
    ])
      need(
        (tableRow(ios, t)?.[4] ?? "").includes("Developer's Advertising or Marketing"),
        `${A}: marketing is on: ${t} needs the purpose Developer's Advertising or Marketing`,
      );
    for (const t of [
      "Personal info → Name",
      "Personal info → Email address",
      "Personal info → Phone number",
    ])
      need(
        (tableRow(play, t)?.[3] ?? "").includes("Advertising or marketing"),
        `${P}: marketing is on: ${t} needs the purpose Advertising or marketing`,
      );
  }
  const payment = tableRow(ios, "Financial Info → Payment Info")?.[1];
  need(
    f.payments.liveKeyRefused ? no(payment) : yes(payment),
    `${A}: Payment Info must be ${f.payments.liveKeyRefused ? "No (live key refused)" : "Yes (a live card can be entered)"}`,
  );

  const aiOn = f.ai.bedrock === true || f.ai.defaultProvider === "anthropic";
  if (aiOn) {
    need(
      (tableRow(ios, "User Content → Other User Content")?.[5] ?? "").includes("Academorix AI"),
      `${A}: AI is on: Other User Content must name Academorix AI questions`,
    );
    need(
      (tableRow(play, "Other user-generated content")?.[0] ?? "").includes("Academorix AI"),
      `${P}: AI is on: Other user-generated content must name Academorix AI questions`,
    );
    const where = [
      ["Amazon Bedrock", f.ai.bedrock ? f.ai.bedrockRegion : null],
      ["Anthropic", f.ai.anthropicGeo],
    ];
    for (const [who, code] of where) {
      if (!code) continue;
      for (const [name, doc] of [
        [A, ios],
        [P, play],
      ])
        need(
          doc.includes(who) && doc.includes(REGION_COUNTRY[code] ?? code),
          `${name}: AI runs on ${who} in ${place(code)}: name the provider and ${REGION_COUNTRY[code] ?? code}`,
        );
    }
  }
  if (f.ai.videoSummaries || f.ai.videoAsk)
    need(
      ios.includes("Google Cloud") && ios.includes("Netherlands"),
      `${A}: video AI is on in production: name Google Cloud in the Netherlands`,
    );

  need(
    (f.minors.ownLoginMinAge ?? 0) >= 13 && f.minors.under13Gate,
    "minors: the Play 13+ audience needs own logins from 13 and the under-13 gate closed in production",
  );
  need(
    /\*\*13–15, 16–17, 18 and over\.\*\*/.test(section(play, 5)),
    `${P} section 5: the target audience answer must be 13–15, 16–17, 18 and over`,
  );
  need(
    ios.includes(`\`${f.advisory.medicalOrTreatmentInformation}\``),
    `${A}: the age rating must state medicalOrTreatmentInformation ${f.advisory.medicalOrTreatmentInformation}`,
  );
  need(
    f.advisory.kidsAgeBand === null && /Kids category: \*\*No\*\*/.test(ios),
    `${A}: Kids category must be No with kidsAgeBand null`,
  );
  return out;
}

/**
 * The permissions a merged AndroidManifest.xml asks for.
 *
 * @param {string} xml - The manifest.
 * @returns {string[]} Short permission names, sorted, without duplicates.
 */
export function manifestPermissions(xml) {
  const names = new Set();
  const re = /<uses-permission(?:-sdk-23)?\b[^>]*\bandroid:name="([^"]+)"[^>]*>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (/tools:node="remove"/.test(m[0])) continue;
    names.add(shortPermission(m[1]));
  }
  return [...names].sort();
}

/**
 * Compares a release build's merged manifest with the declared permissions.
 *
 * @param {string} xml - The merged AndroidManifest.xml.
 * @param {ReturnType<typeof readBuildFacts>["facts"]} f - The facts.
 * @returns {string[]} One line per mismatch.
 */
export function manifestDrift(xml, f) {
  const got = manifestPermissions(xml);
  const out = [];
  for (const p of f.android.blocked)
    if (got.includes(p)) out.push(`manifest asks for ${p}, which app.json blocks`);
  for (const p of got)
    if (
      SENSITIVE_PERMISSIONS.includes(p) &&
      !f.android.permissions.includes(p) &&
      !f.android.blocked.includes(p)
    )
      out.push(
        `manifest asks for ${p}, which app.json does not declare (Play answers say nothing about it)`,
      );
  return out;
}

/**
 * Runs the command line.
 *
 * @param {string[]} argv - Arguments after the script name.
 * @param {{ root: string }} env - The repository root.
 * @returns {{ code: number, out: string }} Exit code and the text to print.
 */
export function main(argv, { root }) {
  const read = (p) => {
    try {
      return readFileSync(join(root, p), "utf8");
    } catch {
      return null;
    }
  };
  const write = argv.includes("--write");
  const mi = argv.indexOf("--manifest");
  const unknown = argv.filter(
    (a, i) => !["--write", "--check", "--manifest"].includes(a) && (mi < 0 || i !== mi + 1),
  );
  if (unknown.length || (mi >= 0 && !argv[mi + 1]))
    return {
      code: 2,
      out: "usage: store-disclosures.mjs [--check | --write] [--manifest <AndroidManifest.xml>]",
    };

  const { facts, problems } = readBuildFacts(read);
  if (problems.length)
    return { code: 2, out: `store-disclosures: cannot read the build:\n${problems.join("\n")}` };
  if (mi >= 0) {
    let xml;
    try {
      xml = readFileSync(resolve(argv[mi + 1]), "utf8");
    } catch {
      return { code: 2, out: `store-disclosures: cannot read ${argv[mi + 1]}` };
    }
    const drift = manifestDrift(xml, facts);
    return drift.length
      ? { code: 1, out: drift.join("\n") }
      : {
          code: 0,
          out: `merged manifest: ${manifestPermissions(xml).join(", ")}; matches app.json`,
        };
  }

  const ios = read(PATHS.appPrivacy) ?? "";
  const next = withFactsBlock(ios, factsBlock(facts));
  if (next === null)
    return { code: 1, out: `${PATHS.appPrivacy}: the generated facts markers are missing` };
  if (write && next !== ios) writeFileSync(join(root, PATHS.appPrivacy), next);
  const drift = disclosureDrift(facts, {
    appPrivacy: write ? next : ios,
    playConsole: read(PATHS.playConsole) ?? "",
  });
  if (!write && next !== ios)
    drift.unshift(
      `${PATHS.appPrivacy}: build facts changed; run pnpm academorix mobile store-disclosures --write, then re-read the answers`,
    );
  return drift.length
    ? { code: 1, out: drift.join("\n") }
    : { code: 0, out: "store disclosures: APP-PRIVACY.md and PLAY-CONSOLE.md match the build" };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const { code, out } = main(process.argv.slice(2), { root });
  (code === 0 ? process.stdout : process.stderr).write(`${out}\n`);
  process.exitCode = code;
}
