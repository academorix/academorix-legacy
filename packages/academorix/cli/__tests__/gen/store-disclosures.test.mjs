/**
 * Tests for the store-disclosure check (ACA-2563, Legal v2.2 T17): the flag and module parsers,
 * the facts block, each answer rule (version, permissions, messaging, wearables, marketing,
 * payments, AI providers and Regions, video AI, minors, age rating), the merged-manifest compare,
 * and that the answer documents in the repository match the build today.
 *
 * Run: `node --test packages/academorix/cli/__tests__/gen/store-disclosures.test.mjs` (`pnpm academorix test gen`).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  PATHS,
  REGION_COUNTRY,
  capabilityProduction,
  disclosureDrift,
  entryText,
  factsBlock,
  main,
  manifestDrift,
  manifestPermissions,
  moduleProduction,
  readBuildFacts,
  section,
  shortPermission,
  tableRow,
  withFactsBlock,
} from "../../src/core/scripts/deploy/store-disclosures.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const read = (p) => {
  try {
    return readFileSync(join(root, p), "utf8");
  } catch {
    return null;
  }
};

const FLAGS = `export const MODULE_FLAGS = {
  facilities: { label: "Facilities", pilot: true, tenantOverridable: false },
  messages: {
    label: "Messaging threads",
    pilot: true,
    note: "on",
  },
  wearables: {
    label: "Wearables",
    pilot: false,
  },
} as const;
const CAPABILITY_FLAGS = {
  "ai.bedrock.region": {
    label: "Region",
    default: { development: "eu-north-1", staging: "eu-north-1", production: "eu-north-1" },
  },
  "ai.provider.bedrock": {
    default: { development: false, staging: true, production: true },
  },
  "ai.video.ask": onInStagingOnly("Ask a video", true),
  "ai.dictation": onFromLaunch("Dictation", true),
  "ai.publicHelp.x": offEverywhere("Off", false),
};
`;

/** Facts that the two fixture documents below answer correctly. */
const FACTS = () => ({
  version: { app: "1.1.0", store: "1.1.0" },
  android: { permissions: ["CAMERA", "NFC"], blocked: ["AD_ID"] },
  advisory: {
    kidsAgeBand: null,
    medicalOrTreatmentInformation: "INFREQUENT_OR_MILD",
    unrestrictedWebAccess: false,
    gambling: false,
  },
  modules: {
    messages: true,
    community: false,
    marketing: true,
    wearables: false,
    medicalRecords: true,
    payments: true,
  },
  ai: {
    bedrock: true,
    defaultProvider: "bedrock",
    bedrockRegion: "eu-north-1",
    anthropicGeo: "us",
    threads: true,
    videoSummaries: false,
    videoAsk: false,
  },
  payments: { liveKeyRefused: true },
  minors: { ownLoginMinAge: 13, under13Gate: true },
});

const IOS = `# App Privacy for version **1.1.0**
Amazon Bedrock in Sweden, Anthropic in the United States. Kids category: **No**. \`INFREQUENT_OR_MILD\`
| Apple data type | Collected? | Linked? | Tracking? | Purposes | Where |
| --- | --- | --- | --- | --- | --- |
| **Contact Info → Name** | Yes | Yes | No | App Functionality, Developer's Advertising or Marketing | x |
| **Contact Info → Email Address** | Yes | Yes | No | App Functionality, Developer's Advertising or Marketing | x |
| **Contact Info → Phone Number** | Yes | Yes | No | App Functionality, Developer's Advertising or Marketing | x |
| **Health & Fitness → Health** | Yes | Yes | No | App Functionality | x |
| **Health & Fitness → Fitness** | No (v1.0) | — | — | — | off |
| **Financial Info → Payment Info** | No (v1.0) | — | — | — | test only |
| **User Content → Emails or Text Messages** | Yes | Yes | No | App Functionality | x |
| **User Content → Other User Content** | Yes | Yes | No | App Functionality | documents; **Academorix AI** questions |
`;

const PLAY = `# Play answers for version **1.1.0**
Amazon Bedrock in Sweden; Anthropic in the United States.

## 4. Content rating
- **Users can interact or exchange content?** **Yes**: messaging.

## 5. Target audience and content
  **13–15, 16–17, 18 and over.** A child gets their own login from 13.

## 6. Data safety
| Google data type | Collected | Optional? | Purposes |
| --- | --- | --- | --- |
| Personal info → Name | Yes | Required | App functionality, Advertising or marketing |
| Personal info → Email address | Yes | Required | App functionality, Advertising or marketing |
| Personal info → Phone number | Yes | Optional | App functionality, Advertising or marketing |
| Health and fitness → Fitness info (off) | No (v1.0) | — | — |
| Messages → Other in-app messages | Yes | Optional | App functionality |
| App activity → Other user-generated content (Academorix AI questions) | Yes | Optional | App functionality |

## 12. Declared permissions
| Permission | Why |
| --- | --- |
| \`CAMERA\` | Scan |
| \`NFC\` | Gate |
| \`com.google.android.gms.permission.AD_ID\` | **Blocked** |
`;

const docs = () => ({ appPrivacy: IOS, playConsole: PLAY });

test("permission short names", () => {
  assert.equal(shortPermission("android.permission.CAMERA"), "CAMERA");
  assert.equal(shortPermission("com.google.android.gms.permission.AD_ID"), "AD_ID");
});

test("module and capability parsers read production defaults", () => {
  assert.equal(moduleProduction(FLAGS, "facilities"), true);
  assert.equal(moduleProduction(FLAGS, "messages"), true);
  assert.equal(moduleProduction(FLAGS, "wearables"), false);
  assert.equal(moduleProduction(FLAGS, "nothing"), null);
  assert.equal(capabilityProduction(FLAGS, "ai.bedrock.region"), "eu-north-1");
  assert.equal(capabilityProduction(FLAGS, "ai.provider.bedrock"), true);
  assert.equal(capabilityProduction(FLAGS, "ai.video.ask"), false);
  assert.equal(capabilityProduction(FLAGS, "ai.dictation"), true);
  assert.equal(capabilityProduction(FLAGS, "ai.publicHelp.x"), false);
  assert.equal(capabilityProduction(FLAGS, "ai.missing"), null);
  assert.match(entryText(FLAGS, "messages") ?? "", /note: "on",\n {2}\},$/);
});

test("the fixture documents match the fixture facts", () => {
  assert.deepEqual(disclosureDrift(FACTS(), docs()), []);
});

test("a version mismatch is reported", () => {
  const f = FACTS();
  f.version.store = "1.2.0";
  const drift = disclosureDrift(f, docs());
  assert.ok(
    drift.some((l) =>
      l.includes("app.json version 1.1.0 != store.config.json apple.version 1.2.0"),
    ),
  );
  assert.ok(drift.some((l) => l.startsWith("APP-PRIVACY.md: says version 1.1.0")));
  assert.ok(drift.some((l) => l.startsWith("PLAY-CONSOLE.md: says version 1.1.0")));
});

test("a new or newly blocked permission must be in section 12", () => {
  const f = FACTS();
  f.android.permissions.push("ACCESS_FINE_LOCATION");
  f.android.blocked.push("NFC");
  const drift = disclosureDrift(f, docs());
  assert.ok(
    drift.includes(
      "PLAY-CONSOLE.md section 12: permission ACCESS_FINE_LOCATION (app.json) is not listed",
    ),
  );
  assert.ok(
    drift.includes("PLAY-CONSOLE.md section 12: NFC is blocked in app.json but not marked Blocked"),
  );
});

test("wearables on needs Fitness Yes in both forms", () => {
  const f = FACTS();
  f.modules.wearables = true;
  const drift = disclosureDrift(f, docs());
  assert.ok(drift.some((l) => l.startsWith("APP-PRIVACY.md: Fitness must be Yes")));
  assert.ok(drift.some((l) => l.startsWith("PLAY-CONSOLE.md: Fitness info must be Yes")));
});

test("messaging on needs the message rows and IARC interaction", () => {
  const ios = IOS.replace(
    "| **User Content → Emails or Text Messages** | Yes",
    "| **User Content → Emails or Text Messages** | No",
  );
  const play = PLAY.replace("**Yes**: messaging", "**No**");
  const drift = disclosureDrift(FACTS(), { appPrivacy: ios, playConsole: play });
  assert.ok(drift.includes("APP-PRIVACY.md: messaging is on: Emails or Text Messages must be Yes"));
  assert.ok(drift.some((l) => l.includes('"Users can interact or exchange content?" must be Yes')));
});

test("marketing on needs the marketing purpose on the contact rows", () => {
  const ios = IOS.replace(
    "| **Contact Info → Phone Number** | Yes | Yes | No | App Functionality, Developer's Advertising or Marketing |",
    "| **Contact Info → Phone Number** | Yes | Yes | No | App Functionality |",
  );
  const play = PLAY.replace(
    "| Personal info → Email address | Yes | Required | App functionality, Advertising or marketing |",
    "| Personal info → Email address | Yes | Required | App functionality |",
  );
  const drift = disclosureDrift(FACTS(), { appPrivacy: ios, playConsole: play });
  assert.deepEqual(drift, [
    "APP-PRIVACY.md: marketing is on: Contact Info → Phone Number needs the purpose Developer's Advertising or Marketing",
    "PLAY-CONSOLE.md: marketing is on: Personal info → Email address needs the purpose Advertising or marketing",
  ]);
  const off = FACTS();
  off.modules.marketing = false;
  assert.deepEqual(disclosureDrift(off, { appPrivacy: ios, playConsole: play }), []);
});

test("a live Stripe key accepted means Payment Info Yes", () => {
  const f = FACTS();
  f.payments.liveKeyRefused = false;
  assert.ok(
    disclosureDrift(f, docs()).some((l) =>
      l.startsWith("APP-PRIVACY.md: Payment Info must be Yes"),
    ),
  );
});

test("AI: the provider and the country of the Region must be named", () => {
  const f = FACTS();
  f.ai.bedrockRegion = "eu-west-1";
  const drift = disclosureDrift(f, docs());
  assert.ok(
    drift.includes(
      "APP-PRIVACY.md: AI runs on Amazon Bedrock in eu-west-1 (Ireland): name the provider and Ireland",
    ),
  );
  assert.ok(
    drift.includes(
      "PLAY-CONSOLE.md: AI runs on Amazon Bedrock in eu-west-1 (Ireland): name the provider and Ireland",
    ),
  );
  const noAiRows = disclosureDrift(FACTS(), {
    appPrivacy: IOS.replace("; **Academorix AI** questions", ""),
    playConsole: PLAY.replace(" (Academorix AI questions)", ""),
  });
  assert.equal(noAiRows.length, 2);
  const bedrockOff = FACTS();
  bedrockOff.ai.bedrock = false;
  bedrockOff.ai.bedrockRegion = "eu-west-1";
  assert.deepEqual(disclosureDrift(bedrockOff, docs()), []);
});

test("video AI on needs Google Cloud in the Netherlands", () => {
  const f = FACTS();
  f.ai.videoAsk = true;
  assert.ok(
    disclosureDrift(f, docs()).some((l) => l.includes("name Google Cloud in the Netherlands")),
  );
});

test("minors: the 13+ audience needs own logins from 13 and the under-13 gate", () => {
  const f = FACTS();
  f.minors.ownLoginMinAge = 8;
  assert.ok(disclosureDrift(f, docs()).some((l) => l.startsWith("minors:")));
  const g = FACTS();
  g.minors.under13Gate = false;
  assert.ok(disclosureDrift(g, docs()).some((l) => l.startsWith("minors:")));
  const under13 = disclosureDrift(FACTS(), {
    appPrivacy: IOS,
    playConsole: PLAY.replace(
      "**13–15, 16–17, 18 and over.**",
      "**6–8, 9–12, 13–15, 16–17, 18 and over.**",
    ),
  });
  assert.ok(under13.some((l) => l.startsWith("PLAY-CONSOLE.md section 5")));
});

test("age rating: medical advisory and Kids category", () => {
  const f = FACTS();
  f.advisory.medicalOrTreatmentInformation = "NONE";
  f.advisory.kidsAgeBand = "NINE_TO_ELEVEN";
  const drift = disclosureDrift(f, docs());
  assert.ok(drift.some((l) => l.includes("medicalOrTreatmentInformation NONE")));
  assert.ok(drift.some((l) => l.includes("Kids category must be No")));
});

test("table rows and sections", () => {
  assert.equal(tableRow(IOS, "Payment Info")?.[1], "No (v1.0)");
  assert.equal(tableRow(IOS, "Not a row"), null);
  assert.match(section(PLAY, 12), /^\n## 12\. Declared permissions/);
  assert.equal(section(PLAY, 99), "");
});

test("the facts block is replaced between its markers only", () => {
  const block = factsBlock(FACTS());
  assert.match(block, /\| Bedrock Region \| eu-north-1 \(Sweden\) \|/);
  assert.match(block, /\| Claude API inference geography \| us \(United States\) \|/);
  assert.match(block, /\| Module `marketing` in production \| on \|/);
  const doc = `a\n${block.split("\n")[0]}\nold\n<!-- store-disclosures:facts:end -->\nb`;
  assert.equal(withFactsBlock(doc, block), `a\n${block}\nb`);
  assert.equal(withFactsBlock("no markers", block), null);
});

test("merged manifest: blocked and undeclared sensitive permissions fail", () => {
  const xml = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.CAMERA"/>
  <uses-permission android:name="android.permission.INTERNET"/>
  <uses-permission-sdk-23 android:name="android.permission.READ_CONTACTS"/>
  <uses-permission android:name="com.google.android.gms.permission.AD_ID"/>
  <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" tools:node="remove"/>
</manifest>`;
  assert.deepEqual(manifestPermissions(xml), ["AD_ID", "CAMERA", "INTERNET", "READ_CONTACTS"]);
  assert.deepEqual(manifestDrift(xml, FACTS()), [
    "manifest asks for AD_ID, which app.json blocks",
    "manifest asks for READ_CONTACTS, which app.json does not declare (Play answers say nothing about it)",
  ]);
  assert.deepEqual(
    manifestDrift('<uses-permission android:name="android.permission.NFC"/>', FACTS()),
    [],
  );
});

test("the command line refuses unknown options", () => {
  assert.equal(main(["--nope"], { root }).code, 2);
  assert.equal(main(["--manifest"], { root }).code, 2);
});

test("the repository's store answers match the build today", () => {
  const { facts, problems } = readBuildFacts(read);
  assert.deepEqual(problems, []);
  const ios = read(PATHS.appPrivacy) ?? "";
  assert.equal(
    withFactsBlock(ios, factsBlock(facts)),
    ios,
    "run pnpm academorix mobile store-disclosures --write",
  );
  assert.deepEqual(
    disclosureDrift(facts, { appPrivacy: ios, playConsole: read(PATHS.playConsole) ?? "" }),
    [],
  );
  assert.deepEqual(main([], { root }), {
    code: 0,
    out: "store disclosures: APP-PRIVACY.md and PLAY-CONSOLE.md match the build",
  });
});

// ACA-3982: the region map follows the region model. Every cloud region a cell can run in (the data
// regions', the interim entries' and the staging place's `cloudRegion`) names its country, read from
// the model's own source, so no active region is ever printed without one.
test("REGION_COUNTRY names a country for every cloud region the region model can make active", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const model = readFileSync(
    resolve(here, "../../../domain/src/core/platform/data-regions.ts"),
    "utf8",
  );
  const regions = [...model.matchAll(/cloudRegion: "([a-z]{2}(?:-[a-z]+)+-\d{1,2})"/g)].map(
    (m) => m[1],
  );
  assert.ok(regions.includes("eu-south-1") && regions.includes("eu-north-1"), regions.join(","));
  for (const r of new Set(regions))
    assert.ok(REGION_COUNTRY[r], `REGION_COUNTRY has no entry for ${r}`);
});
