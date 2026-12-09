/*
 * The data-region registry (ADR 0046, Phase 0): where an academy's data lives. A data region is a
 * "cell" — one Encore environment per stage, in its own cloud account and region, with its own
 * databases, buckets and secrets. Every academy has exactly one home region, fixed at sign-up
 * (`tenants.data_region`), and all its personal data stays there.
 *
 * Not to be confused with an academy's own "regions" (`Region` in tenancy.ts: a scope level that
 * groups branches commercially). This file is about hosting and residency only.
 *
 * Phase 0 (this registry): the app is region-aware with exactly one live region, id `uae` (its
 * logic fields still describe AWS me-central-1). CTO ruling 28 Nov (ACA-2543 r4, b): the UAE is
 * the academy's OPERATING region, never where its data is stored; the id is not re-keyed and
 * nothing migrates. WHERE THE DATA IS HOSTED TODAY is the display-only
 * `hosting` text: Amazon Web Services in Milan, Italy (eu-south-1), for now (the owner-signed
 * interim EU hosting package of 3 Dec 2026, FIG-88, ACA-3137: the UAE, Bahrain and Saudi Arabia are
 * paused due to current circumstances, and the data returns to the Gulf when service there
 * resumes; Google Cloud in Doha, Qatar before it, ACA-2125); its note is the wording of
 * `DATA_LOCATION` (`company-facts.ts`, ACA-2543). Screens that
 * say where data is stored show `hosting`, never the region's name. KSA is the one region shown as "coming soon" (sign-up shows it disabled);
 * Bahrain is `planned` and shown nowhere. A region is a property of an academy — never a
 * switcher level and never a host of its own (no `uae.` / `ksa.` app hosts). Opening a
 * region later means flipping its status and filling its environments, origins and processor
 * policy here (the runbook in cbc6fc6270:docs/plans/regions-phase1.md) — this entry is data, reviewed like
 * the `regions` block of `runway.yaml`.
 *
 * EVERY processor (not only the twelve policies below) is listed in `processors.ts` and re-exported from here: the single
 * source of the Data residency page and of /trust (`PROCESSOR_CATALOGUE`, `processorGroups`).
 *
 * INTERIM hosting (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026): `INTERIM_REGION_REGISTRY` lists
 * the places a cell may run in meanwhile (AWS EU Milan eu-south-1, Paris eu-west-3 as the fallback).
 * They are not data regions: a cell there serves an existing region and only reports its true place
 * (`withInterimHosting`, `regionForEncoreEnv`'s `selfhostRegion`); `residency-display.ts` is what
 * /trust, residency.json and the Ops banner show while one is active.
 *
 * STAGING place label (ACA-3137 wave h4, CTO 3 Dec 2026): `STAGING_REGION_REGISTRY` holds "EU (Sweden),
 * staging" (AWS eu-north-1), the self-hosted staging box. Test data only: it is valid for the exact
 * `staging-selfhost` environment alone (`stagingRegionForEncoreEnv`), refused for every other environment
 * (`selfhostRegionRefused`), and in no production list, /trust, residency.json or legal text.
 *
 * Read it through the helpers below; never compare region ids in a screen. The services resolve
 * their own region from the Encore environment name (`regionForEncoreEnv`, used by
 * `services/platform/service-kit/env-config.ts` `currentRegion()`).
 */

import { DATA_LOCATION } from "../company-facts";
import { isSelfhostMarker } from "./selfhost-marker";

/** A region id. A literal union so Encore's parser can read it on wire types. */
export type DataRegionId = "uae" | "ksa" | "bhr";

/**
 * `live`: academies can be created there. `coming_soon`: shown (sign-up lists it disabled),
 * never selectable. `planned`: in the registry for planning only, shown in no UI.
 */
export type DataRegionStatus = "live" | "coming_soon" | "planned";

/** The two deployed stages. Local runs and `encore test` resolve to the default region. */
export type DataRegionStage = "staging" | "production";

/**
 * How a region may use an outside processor (ADR 0046 §8):
 *   in_region          runs inside the region; nothing leaves it
 *   no_personal_data   receives no personal data (crash reports, consented product analytics)
 *   transfer_basis     receives personal data abroad under a DPA / transfer basis
 *   abroad_exception   processing abroad as a recorded exception; nothing is stored there
 *   off                not used in this region; the feature reports "not configured"
 */
export type ProcessorUse =
  | "in_region"
  | "no_personal_data"
  | "transfer_basis"
  | "abroad_exception"
  | "off";

export interface ProcessorPolicy {
  readonly use: ProcessorUse;
  /** Where the processing happens (a cloud region, `us`, `global`); null when off. */
  readonly location: string | null;
  /**
   * Where a sending provider sends from, when that differs from where its data is stored (Resend:
   * stored in the US, sent from the region of the sending domain). Absent when the same.
   */
  readonly sendsFrom?: string;
  /** The decision behind it, for the next reader (never shown to a member). */
  readonly note: string;
}

/** The processors ADR 0046 §8 lists, by key. */
export type ProcessorKey =
  | "stripe"
  | "resend"
  | "twilio"
  | "didit"
  | "anthropic"
  | "bedrock"
  | "textract"
  | "fileScan"
  | "sentry"
  | "posthog"
  | "googleWallet"
  | "cloudflareStream";

/** One Encore environment of a region. */
export interface DataRegionEnvironment {
  readonly name: string;
  readonly stage: DataRegionStage;
  /**
   * `primary`: the region's own environment for that stage. `legacy`: Encore Cloud's original
   * environment, kept until the cutover. `demo`: fake data only (demos and sales).
   */
  readonly role: "primary" | "legacy" | "demo";
}

export interface DataRegion {
  readonly id: DataRegionId;
  /** Display names; the registry carries every catalogue locale so no screen hard-codes one. */
  readonly name: { readonly en: string; readonly ar: string; readonly ru: string };
  /** The short name a chip shows beside the flag ("UAE"). */
  readonly shortName: { readonly en: string; readonly ar: string; readonly ru: string };
  /**
   * ISO 3166-1 alpha-2 of the country the data stays in. It is also the region's flag: apps draw
   * it from `country-flag-icons` (apps/academorix/docs/src/internal/standards/ui.md: no emoji as icons), always beside the
   * name, never alone.
   */
  readonly country: string;
  readonly status: DataRegionStatus;
  /** Exactly one region is the default: local runs, tests and untagged tokens belong to it. */
  readonly default: boolean;
  readonly cloud: "aws";
  /** The cloud region; null while the provider has not opened one we can cite. */
  readonly cloudRegion: string | null;
  /** Every Encore environment that serves this region. Empty for a region not open yet. */
  readonly environments: readonly DataRegionEnvironment[];
  /**
   * Where the region's data is hosted TODAY, for display only (ACA-2125): the words every screen
   * shows for "Data hosted in", and the notice line. Null for a region that is not open. The note
   * is `DATA_LOCATION.processing` (legal v2.2, ACA-2543); change it only with the legal text.
   */
  readonly hosting: {
    /** ISO 3166-1 alpha-2 of the hosting country (never drawn as a flag: ui.md "Flags"). */
    readonly country: string;
    /**
     * The place members read wherever an app says where personal data is hosted ("Milan, Italy"):
     * the city and the country only, never the provider or a cloud region code (CTO 30 Nov 2026,
     * ACA-2872 r4). The provider is due to change (ACA-96), so member copy never depends on it; the
     * provider detail lives on the operators' providers page and in the sub-processor list only.
     */
    readonly name: { readonly en: string; readonly ar: string; readonly ru: string };
    readonly note: { readonly en: string; readonly ar: string; readonly ru: string };
    /**
     * The sign-up region card's subline (ACA-2543 r4): the region is where the academy operates,
     * this line is where its data is stored. Names the place only (city and country), never
     * the provider or a cloud region code (ACA-2872 r4).
     */
    readonly stored: { readonly en: string; readonly ar: string; readonly ru: string };
    /** The same in a few words, for the operators' region label and tooltip ("data stored in Italy, for now"). */
    readonly storedIn: { readonly en: string; readonly ar: string; readonly ru: string };
  } | null;
  /** The public API origin per stage (no trailing slash); null = none yet. */
  readonly apiOrigin: { readonly staging: string | null; readonly production: string | null };
  readonly processors: { readonly [K in ProcessorKey]: ProcessorPolicy };
  /**
   * Set only on the region a cell reports while it runs in an INTERIM hosting place
   * (`INTERIM_REGION_REGISTRY`, ACA-3137): which interim entry moved its `cloudRegion`, `hosting`
   * and `processors`. Absent everywhere else, so every registry entry reads as before.
   */
  readonly interim?: { readonly key: InterimRegionKey; readonly label: LocalisedName };
}

/** A name in every catalogue locale the registry carries. */
export interface LocalisedName {
  readonly en: string;
  readonly ar: string;
  readonly ru: string;
}

const OFF = (note: string): ProcessorPolicy => ({ use: "off", location: null, note });

/** The registry. Order is display order. */
export const DATA_REGION_REGISTRY: readonly DataRegion[] = [
  {
    id: "uae",
    name: {
      en: "United Arab Emirates",
      ar: "الإمارات العربية المتحدة",
      ru: "Объединённые Арабские Эмираты",
    },
    shortName: { en: "UAE", ar: "الإمارات", ru: "ОАЭ" },
    country: "AE",
    status: "live",
    default: true,
    cloud: "aws",
    cloudRegion: "me-central-1",
    environments: [
      { name: "staging-aws", stage: "staging", role: "primary" },
      { name: "production-aws", stage: "production", role: "primary" },
      // Encore Cloud's original environments (owner, 2026-11-12): `staging` stays as the demo
      // environment with fake data only; `prod` is deleted after the cutover to `production-aws`.
      { name: "staging", stage: "staging", role: "demo" },
      { name: "prod", stage: "production", role: "legacy" },
    ],
    // The interim EU hosting (owner-signed Hetzner pack W2, 9 Dec 2026, ACA-4070; replaces the Milan
    // words of ACA-3137): the data is in Helsinki, Finland (Hetzner) for now, and returns to the Gulf
    // when service there resumes.
    hosting: {
      country: "FI",
      name: {
        en: "Helsinki, Finland",
        ar: "هلسنكي، فنلندا",
        ru: "Хельсинки, Финляндия",
      },
      note: {
        en: DATA_LOCATION.en.processing,
        ar: DATA_LOCATION.ar.processing,
        ru: DATA_LOCATION.ru.processing,
      },
      stored: {
        en: "Data stored in Helsinki, Finland, for now",
        ar: "البيانات مخزّنة حالياً في هلسنكي، فنلندا",
        ru: "Данные пока хранятся в Хельсинки, Финляндия",
      },
      storedIn: {
        en: "data stored in Finland, for now",
        ar: "البيانات مخزّنة حالياً في فنلندا",
        ru: "данные пока хранятся в Финляндии",
      },
    },
    // The origins of the primary environments: `staging-aws` lives on academorix.online; the
    // demo environment `staging` keeps `staging.api.academorix.com` (services/platform/service-kit/env-config.ts).
    apiOrigin: {
      staging: "https://api.academorix.online",
      production: "https://api.academorix.com",
    },
    processors: {
      stripe: {
        use: "transfer_basis",
        location: "global",
        note: "One Figentra platform account for every region; Stripe's DPA / SCCs.",
      },
      resend: {
        use: "transfer_basis",
        location: "us",
        sendsFrom: "eu-west-1",
        note: "Email delivery (address, subject, body). Stored in the US: Resend keeps account data, email metadata, logs and API records in the United States whatever the sending region (resend.com/docs/dashboard/domains/regions). Sent from Ireland: the sending domains academorix.com and mail.academorix.com are in the eu-west-1 region (owner, 23 Nov 2026), which only chooses where the mail leaves from. Needs its DPA.",
      },
      twilio: {
        use: "transfer_basis",
        location: "us",
        note: "SMS and Verify; off for the pilot (E-7) until the DPA is in place.",
      },
      didit: {
        use: "transfer_basis",
        location: "eu",
        note: "Identity checks; off for the pilot (P-12) until the DPA is in place.",
      },
      anthropic: {
        use: "abroad_exception",
        location: "us",
        note: "Owner 2026-11-12: AI processing abroad is a recorded exception; nothing is stored there. Off until the DPIA is signed.",
      },
      bedrock: {
        use: "abroad_exception",
        location: "eu-north-1",
        note: "Z.ai GLM-5 only (not offered in me-central-1); the same recorded exception as Anthropic.",
      },
      textract: OFF("OCR runs in eu-west-1 only; stays off for UAE academies (owner 2026-11-12)."),
      fileScan: {
        use: "in_region",
        location: "me-central-1",
        note: "Malware scanning runs where the data is hosted: the scan location follows the active region (ADR 0046 §8).",
      },
      sentry: {
        use: "no_personal_data",
        location: "eu",
        note: "No user, IP, screenshot or replay (ADR 0008).",
      },
      posthog: {
        use: "no_personal_data",
        location: "eu",
        note: "Catalogued props only, consent-gated; off for the pilot (E-6).",
      },
      googleWallet: OFF("Google would store member names abroad (owner 2026-11-12)."),
      // The owner-signed Cloudflare Stream addition to the community DPIA and the community_video
      // consent (3 Dec 2026, FIG-88): community video may be processed and served from Cloudflare's
      // network around the world, only with a guardian's community video yes; the flag stays off.
      cloudflareStream: {
        use: "transfer_basis",
        location: "global",
        note: "Community live video, clips and replays only, behind community.video.available (off) and a guardian's community video yes: Cloudflare, our video provider, handles the video and may process and serve it from its network around the world (the owner-signed Cloudflare Stream addition and community_video consent, 3 Dec 2026). Everything else in the community stays in the Academorix backend, which is hosted on AWS in Milan, Italy, for now.",
      },
    },
  },
  {
    id: "ksa",
    name: { en: "Saudi Arabia", ar: "المملكة العربية السعودية", ru: "Саудовская Аравия" },
    shortName: { en: "KSA", ar: "السعودية", ru: "КСА" },
    country: "SA",
    status: "coming_soon",
    default: false,
    cloud: "aws",
    // AWS has announced its Saudi region for December 2026 but publishes no region code yet:
    // confirm the code (and Encore's support for it) at launch, then fill it in (ADR 0046).
    cloudRegion: null,
    environments: [],
    hosting: null,
    // Regional API hosts are `api.<region>.academorix.com`; today's `api.academorix.com` is the UAE.
    apiOrigin: { staging: null, production: "https://api.ksa.academorix.com" },
    processors: {
      stripe: OFF("Not open yet."),
      resend: OFF("Not open yet."),
      twilio: OFF("Not open yet."),
      didit: OFF("Not open yet."),
      anthropic: OFF("Not open yet."),
      bedrock: OFF("Not open yet."),
      textract: OFF("Not open yet."),
      fileScan: OFF("Not open yet."),
      sentry: OFF("Not open yet."),
      posthog: OFF("Not open yet."),
      googleWallet: OFF("Not open yet."),
      cloudflareStream: OFF("Not open yet."),
    },
  },
  {
    // Planned (owner, 2026-11-13): an option for GCC academies; listed for planning, shown nowhere.
    id: "bhr",
    name: { en: "Bahrain", ar: "البحرين", ru: "Бахрейн" },
    shortName: { en: "Bahrain", ar: "البحرين", ru: "Бахрейн" },
    country: "BH",
    status: "planned",
    default: false,
    cloud: "aws",
    cloudRegion: "me-south-1",
    environments: [],
    hosting: null,
    apiOrigin: { staging: null, production: "https://api.bhr.academorix.com" },
    processors: {
      stripe: OFF("Not open."),
      resend: OFF("Not open."),
      twilio: OFF("Not open."),
      didit: OFF("Not open."),
      anthropic: OFF("Not open."),
      bedrock: OFF("Not open."),
      textract: OFF("Not open."),
      fileScan: OFF("Not open."),
      sentry: OFF("Not open."),
      posthog: OFF("Not open."),
      googleWallet: OFF("Not open."),
      cloudflareStream: OFF("Not open."),
    },
  },
];

/** Every region id, in display order. */
export const DATA_REGION_IDS: readonly DataRegionId[] = DATA_REGION_REGISTRY.map((r) => r.id);

/* ------------------------------------------------------------------ interim hosting (ACA-3137) */

/**
 * An interim hosting entry's key. Written out (never computed from the registry) so Encore's parser
 * reads it on wire types: `eu-milan` (AWS eu-south-1, the owner's choice), `fi-helsinki` (Hetzner
 * Helsinki, Finland, cloud region code `eu-hel-1`; owner 9 Dec 2026, ACA-4070) and `eu-paris` (AWS
 * eu-west-3, the fallback).
 */
export type InterimRegionKey = "eu-milan" | "fi-helsinki" | "eu-paris";

/**
 * An INTERIM hosting place (owner via the CTO, FIG-88, 3 Dec 2026; the owner signed the interim EU
 * package the same day): a cell that serves an existing data region (`serves`) from a cloud region
 * the published legal texts did not name before. It is not a data region of its own: an academy's
 * region (`tenants.data_region`) stays the one it was created in, sign-up, the AI residency gate and
 * the tenancy cell check keep comparing that id, and nothing migrates. What changes while a cell
 * runs there is what the cell REPORTS about where it is: its cloud region, its hosting place and its
 * processor policy (`regionForEncoreEnv` returns the served region with these three taken from the
 * entry and `interim` set). The words are data (a place and a label), never a legal sentence.
 */
export interface InterimRegion {
  readonly key: InterimRegionKey;
  readonly interim: true;
  /** The operators' label ("EU (Italy)"); the display words are the `residency` locale namespace's. */
  readonly label: LocalisedName;
  readonly cloud: "aws" | "hetzner";
  /** The cloud region the cell runs in. */
  readonly cloudRegion: string;
  /** The data region whose academies the cell serves meanwhile (their region id does not change). */
  readonly serves: DataRegionId;
  /** Where the data is hosted while the cell runs here (same shape as `DataRegion.hosting`). */
  readonly hosting: NonNullable<DataRegion["hosting"]>;
  /**
   * The processor policy while the cell runs here. Rule (ACA-3137): the strictest policy of a
   * region in service, `uae`, copied use for use, nothing extra allowed (Bedrock eu-north-1 and
   * Textract stay as they are there, although the EU is no longer abroad: widening them is the
   * owner's decision, not this entry's). An `in_region` row runs inside the cell, so its location
   * is the cell's cloud region. `ksa` and `bhr` are all `off` only because they are not open: a
   * placeholder, not a policy. Nothing is switched off for the interim place either: medical and
   * every other module keep their own flags (owner, 3 Dec: medical stays on in the EU).
   */
  readonly processors: { readonly [K in ProcessorKey]: ProcessorPolicy };
  /** The platform flag that is on while a cell runs here (`residency.interimEu`, packages/academorix/api flags.ts). */
  readonly flag: "residency.interimEu";
  /**
   * The one line the backend logs at startup while the cell runs here ("Interim EU hosting (Milan,
   * eu-south-1)"). Neutral plain words, no personal data. The Ops banner says the same from the
   * `residency` locale namespace (`banner`), in the operator's language.
   */
  readonly notice: string;
  /**
   * Whether the owner's signature covers this entry (ACA-3982 wave r6, Lukas review of 3 Dec): the
   * root `runway.yaml` lists its cloud region under `regions.data`. An entry without it is REFUSED
   * everywhere, fail closed: {@link interimRegion} and {@link interimRegionForEncoreEnv} never answer
   * it, {@link activeCloudRegion} never takes its cloud region, {@link withInterimHosting} and the
   * residency display ignore it. Flipping it needs the owner's new signature first.
   */
  readonly signed: boolean;
}

/** Whether an interim entry may be used at all: the owner signed it ({@link InterimRegion.signed}). */
export function isSignedInterimRegion(entry: InterimRegion | null | undefined): boolean {
  return entry?.signed === true;
}

/** The served region's policy, use for use, with `in_region` rows moved into the interim cell. */
function interimProcessors(
  served: DataRegionId,
  cloudRegion: string,
): { readonly [K in ProcessorKey]: ProcessorPolicy } {
  const base = DATA_REGION_REGISTRY.find((r) => r.id === served)!.processors;
  const out = {} as { [K in ProcessorKey]: ProcessorPolicy };
  for (const key of Object.keys(base) as ProcessorKey[]) {
    const p = base[key];
    out[key] = {
      ...p,
      location: p.use === "in_region" ? cloudRegion : p.location,
      note: `Interim cell (${cloudRegion}): the ${served} policy, use for use, nothing extra allowed. ${p.note}`,
    };
  }
  return out;
}

/**
 * The interim hosting entries, the owner's choice first (FIG-88, 3 Dec 2026): AWS EU Milan
 * (eu-south-1), with Paris (eu-west-3) kept as the fallback. Both serve the `uae` region. Which one
 * a cell reports follows the region it runs in (`interimRegionForEncoreEnv`), so the active entry
 * is always the running one. The owner signed the interim EU package on 3 Dec for eu-south-1 only:
 * real academy data may be imported (no import refusal), and medical stays on. ACA-3982 wave r6: an
 * entry with `signed: false` (eu-west-3, not listed in runway.yaml `regions.data`) is never used.
 */
export const INTERIM_REGION_REGISTRY: readonly InterimRegion[] = [
  {
    key: "eu-milan",
    interim: true,
    label: {
      en: "EU (Italy)",
      ar: "الاتحاد الأوروبي (إيطاليا)",
      ru: "ЕС (Италия)",
    },
    cloud: "aws",
    cloudRegion: "eu-south-1",
    serves: "uae",
    hosting: {
      country: "IT",
      name: { en: "Milan, Italy", ar: "ميلانو، إيطاليا", ru: "Милан, Италия" },
      // A place, not a legal sentence.
      note: {
        en: "Data stored in Milan, Italy (temporary)",
        ar: "البيانات مخزّنة في ميلانو، إيطاليا (مؤقتاً)",
        ru: "Данные хранятся в Милане, Италия (временно)",
      },
      stored: {
        en: "Data stored in Milan, Italy",
        ar: "البيانات مخزّنة في ميلانو، إيطاليا",
        ru: "Данные хранятся в Милане, Италия",
      },
      storedIn: {
        en: "data stored in Italy",
        ar: "البيانات مخزّنة في إيطاليا",
        ru: "данные хранятся в Италии",
      },
    },
    processors: interimProcessors("uae", "eu-south-1"),
    flag: "residency.interimEu",
    notice: "Interim EU hosting (Milan, eu-south-1)",
    signed: true,
  },
  {
    // Owner, 9 Dec 2026 (ACA-4070): Academorix production on Hetzner Helsinki, Finland, while the
    // AWS account is blocked for new launches. Signed for data (runway.yaml regions.data lists
    // eu-hel-1); the public sentences naming Finland wait for his signature of the texts. Hetzner has
    // no AWS-style region code, so `eu-hel-1` is this model's code for its Helsinki location (hel1).
    key: "fi-helsinki",
    interim: true,
    label: {
      en: "EU (Finland)",
      ar: "الاتحاد الأوروبي (فنلندا)",
      ru: "ЕС (Финляндия)",
    },
    cloud: "hetzner",
    cloudRegion: "eu-hel-1",
    serves: "uae",
    hosting: {
      country: "FI",
      name: { en: "Helsinki, Finland", ar: "هلسنكي، فنلندا", ru: "Хельсинки, Финляндия" },
      // A place, not a legal sentence.
      note: {
        en: "Data stored in Helsinki, Finland (temporary)",
        ar: "البيانات مخزّنة في هلسنكي، فنلندا (مؤقتاً)",
        ru: "Данные хранятся в Хельсинки, Финляндия (временно)",
      },
      stored: {
        en: "Data stored in Helsinki, Finland",
        ar: "البيانات مخزّنة في هلسنكي، فنلندا",
        ru: "Данные хранятся в Хельсинки, Финляндия",
      },
      storedIn: {
        en: "data stored in Finland",
        ar: "البيانات مخزّنة في فنلندا",
        ru: "данные хранятся в Финляндии",
      },
    },
    processors: interimProcessors("uae", "eu-hel-1"),
    flag: "residency.interimEu",
    notice: "Interim EU hosting (Helsinki, Finland, Hetzner)",
    signed: true,
  },
  {
    key: "eu-paris",
    interim: true,
    label: {
      en: "EU (France)",
      ar: "الاتحاد الأوروبي (فرنسا)",
      ru: "ЕС (Франция)",
    },
    cloud: "aws",
    cloudRegion: "eu-west-3",
    serves: "uae",
    hosting: {
      country: "FR",
      name: { en: "Paris, France", ar: "باريس، فرنسا", ru: "Париж, Франция" },
      // A place, not a legal sentence.
      note: {
        en: "Data stored in Paris, France (temporary)",
        ar: "البيانات مخزّنة في باريس، فرنسا (مؤقتاً)",
        ru: "Данные хранятся в Париже, Франция (временно)",
      },
      stored: {
        en: "Data stored in Paris, France",
        ar: "البيانات مخزّنة في باريس، فرنسا",
        ru: "Данные хранятся в Париже, Франция",
      },
      storedIn: {
        en: "data stored in France",
        ar: "البيانات مخزّنة في فرنسا",
        ru: "данные хранятся во Франции",
      },
    },
    processors: interimProcessors("uae", "eu-west-3"),
    flag: "residency.interimEu",
    notice: "Interim EU hosting (Paris, eu-west-3)",
    // ACA-3982 wave r6: not signed (runway.yaml regions.data does not list eu-west-3; it needs a new
    // owner signature before any use), so this entry is refused everywhere until then.
    signed: false,
  },
];

/**
 * One SIGNED interim entry by key; undefined for any other key (an empty or unset build value
 * included) and for an entry the owner has not signed ({@link InterimRegion.signed}: `eu-paris`).
 */
export function interimRegion(key: string | null | undefined): InterimRegion | undefined {
  if (!key) return undefined;
  const entry = INTERIM_REGION_REGISTRY.find((r) => r.key === key);
  return isSignedInterimRegion(entry) ? entry : undefined;
}

/**
 * The self-hosted Encore environment names, exactly (ACA-3137 wave h5, CTO 3 Dec): the infra config's
 * `env_name` for the production image (`build-image.sh <sha> --env-name production-selfhost`,
 * RUNBOOK-PROD.md section 12) and for staging (`gen-infra-config.mjs`'s default, the name `up.sh` and
 * docker-compose.yml run under, `STAGING_SELFHOST_ENV_NAME`). Written out, never computed.
 */
export type SelfhostEnvName = "production-selfhost" | "staging-selfhost";

/** The production self-hosted environment name (the one the interim EU rule is pinned to). */
export const PRODUCTION_SELFHOST_ENV_NAME = "production-selfhost";

/** Both self-hosted environment names, checked against the written-out union. */
export const SELFHOST_ENV_NAMES = [
  "production-selfhost",
  "staging-selfhost",
] as const satisfies readonly SelfhostEnvName[];

/**
 * Whether an Encore environment name is a self-hosted one: exactly `production-selfhost` or
 * `staging-selfhost` (ACA-3137 wave h5). No pattern, no case folding, no trimming: a lookalike
 * (`selfhost-dev`, `my-selfhost`, `production-selfhost-x`, `PRODUCTION-SELFHOST`), an empty name and
 * an unset one are not self-hosted, so the host region is never read for them.
 */
export function isSelfhostEnvName(envName: string | null | undefined): envName is SelfhostEnvName {
  return envName === "production-selfhost" || envName === "staging-selfhost";
}

/*
 * The self-host marker (`ACADEMORIX_SELFHOST=1`) and its ONE helper live in ./selfhost-marker.ts, a
 * file with no imports, so the production-selfhost CDK app that sets the marker (infra/selfhost
 * config.ts `SELFHOST_MARKER`) reads the same definition (ACA-3982 wave r3). Re-exported here: the
 * region model is where the backend reads them.
 */
export {
  isSelfhostMarker,
  SELFHOST_ENV_NAME_VAR,
  SELFHOST_MARKER_NAME,
  SELFHOST_MARKER_VALUE,
} from "./selfhost-marker";

/**
 * An environment name that LOOKS self-hosted: `selfhost`, `self-host`, `self_host` or `self host`,
 * in any case, anywhere in the name.
 */
const SELFHOST_LOOKALIKE = /self[-_ ]?host/i;

/**
 * Whether an environment name looks self-hosted without being one of the two exact names (ACA-3982
 * wave r3, CTO 3 Dec): it carries `selfhost` / `self-host` in any case and anywhere (`selfhost-dev`,
 * `Production-Selfhost`, `production-selfhost `, `staging-self-host`, `prodselfhost2`) but is not
 * exactly `production-selfhost` / `staging-selfhost`. Such a name never runs: the boot check
 * refuses it with or without the marker ({@link selfhostBootRefusal}). It never decides that a cell
 * IS self-hosted; {@link isSelfhostEnvName} alone does.
 */
export function isSelfhostLookalikeName(envName: string | null | undefined): boolean {
  return (
    typeof envName === "string" && !isSelfhostEnvName(envName) && SELFHOST_LOOKALIKE.test(envName)
  );
}

/** Why a process refuses to start (the boot check). Written out, never computed. */
export type SelfhostBootRefusal =
  | "marker_without_selfhost_name"
  | "selfhost_name_without_marker"
  | "marker_not_exact"
  | "selfhost_name_lookalike"
  | "host_env_name_mismatch";

/**
 * The boot check (ACA-3982 wave r2, CTO 3 Dec): whether a process with this `ACADEMORIX_SELFHOST`
 * value and this Encore environment name must refuse to start. The marker and an exact self-hosted
 * name come together or not at all:
 * - the marker is on (exactly `"1"`) and the name is not exactly `production-selfhost` /
 *   `staging-selfhost` (a lookalike, an Encore Cloud name, an empty name):
 *   `marker_without_selfhost_name`;
 * - the name is exactly one of them and the marker is not exactly `"1"` (unset, empty, `" 1 "`,
 *   `"true"`): `selfhost_name_without_marker`;
 * - any other name with the variable set to something else than `"1"` (`"0"`, `"true"`, `" 1"`):
 *   `marker_not_exact`, an ambiguous marker never boots. An empty value counts as unset;
 * - without the marker, a name that looks self-hosted but is not exactly one of the two
 *   ({@link isSelfhostLookalikeName}: `selfhost-dev`, `Production-Selfhost`, `staging-self-host`):
 *   `selfhost_name_lookalike` (ACA-3982 wave r3). With the marker such a name is already
 *   `marker_without_selfhost_name`, so a lookalike name never boots, marker or not;
 * - otherwise, the host's expected name (`hostEnvName`, the `ACADEMORIX_SELFHOST_ENV_NAME` the
 *   compose file and `academorix-up` set, {@link SELFHOST_ENV_NAME_VAR}) is set (an empty value
 *   counts as set) and is not exactly the image's name: `host_env_name_mismatch` (ACA-3982 fix round
 *   1): a `staging-selfhost` image on the production host, or a `production-selfhost` image on the
 *   staging box, never boots. Unset (undefined / null), it decides nothing.
 *
 * Null (boots): the two good pairs (`"1"` with `production-selfhost` or `staging-selfhost`, and the
 * host's name unset or exactly the same), and every cell without either variable under a name that is
 * neither self-hosted nor a lookalike (Encore Cloud, local, `encore test`).
 */
export function selfhostBootRefusal(
  marker: string | null | undefined,
  envName: string | null | undefined,
  hostEnvName?: string | null,
): SelfhostBootRefusal | null {
  const selfhostName = isSelfhostEnvName(envName);
  if (isSelfhostMarker(marker)) {
    if (!selfhostName) return "marker_without_selfhost_name";
  } else {
    if (selfhostName) return "selfhost_name_without_marker";
    if (marker !== undefined && marker !== null && marker !== "") return "marker_not_exact";
    if (isSelfhostLookalikeName(envName)) return "selfhost_name_lookalike";
  }
  if (hostEnvName !== undefined && hostEnvName !== null && hostEnvName !== envName)
    return "host_env_name_mismatch";
  return null;
}

/**
 * The interim entry a cell runs in: a self-hosted environment whose host says it runs in an
 * interim entry's cloud region (`ACADEMORIX_SELFHOST_REGION`, set by the host's `academorix-up`,
 * infra/selfhost RUNBOOK-PROD.md). Undefined for any other environment, and for a self-hosted one
 * whose region is unset or any other (me-central-1, me-south-1), or the cloud region of an entry
 * the owner has not signed (ACA-3982 wave r6: eu-west-3).
 */
export function interimRegionForEncoreEnv(
  envName: string | null | undefined,
  selfhostRegion: string | null | undefined,
): InterimRegion | undefined {
  if (!isSelfhostEnvName(envName)) return undefined;
  const r = selfhostRegion?.trim().toLowerCase();
  return r
    ? INTERIM_REGION_REGISTRY.find((e) => isSignedInterimRegion(e) && e.cloudRegion === r)
    : undefined;
}

/**
 * `region` as a cell running in `interim` reports it: the same id, name and status (the academy's
 * region does not change), with the interim entry's cloud region, hosting place and processor
 * policy, and `interim` set. `region` unchanged when the entry serves another region, and when the
 * owner has not signed the entry (ACA-3982 wave r6: its words are never reported).
 */
export function withInterimHosting(region: DataRegion, interim: InterimRegion): DataRegion {
  if (!isSignedInterimRegion(interim) || interim.serves !== region.id) return region;
  return {
    ...region,
    cloudRegion: interim.cloudRegion,
    hosting: interim.hosting,
    processors: interim.processors,
    interim: { key: interim.key, label: interim.label },
  };
}

/**
 * The registry as a cell reports it (ACA-3137): `cell` (its own region, as `regionForEncoreEnv`
 * answers it) in place of the registry's entry with the same id while it runs on interim hosting, so
 * every reader of the registry by id (the AI data-flow view's storage place) names the running place,
 * never Doha. The registry itself, the same array, when `cell` is not interim.
 */
export function hostedRegistry(
  cell: DataRegion,
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
): readonly DataRegion[] {
  if (!cell.interim) return registry;
  return registry.map((r) => (r.id === cell.id ? cell : r));
}

/**
 * A region by id as a cell on interim hosting shows it (the landing's /trust, with the interim key the
 * API's public `GET /platform/residency` names at request time, wave h3): `dataRegion(id)` itself, the
 * same object, when `interimKey` is empty or names no entry, so the default page is unchanged.
 */
export function hostedDataRegion(
  id: string,
  interimKey: string | null | undefined,
): DataRegion | undefined {
  const region = dataRegion(id);
  const interim = interimRegion(interimKey);
  return region && interim ? withInterimHosting(region, interim) : region;
}

/* -------------------------------------------------- the staging place label (ACA-3137 wave h4) */

/**
 * A staging place's key. Written out (never computed) so a wire type can carry it. One entry:
 * `eu-sweden-staging`, the staging self-hosted box in AWS eu-north-1 (Stockholm).
 */
export type StagingRegionKey = "eu-sweden-staging";

/**
 * The exact Encore environment name of the self-hosted STAGING stack: the infra config's `env_name`
 * (`infra/selfhost/gen-infra-config.mjs` default, used by `up.sh` and `docker-compose.yml`). Matched
 * exactly, never by pattern: `production-selfhost` and every other name contain no match.
 */
export const STAGING_SELFHOST_ENV_NAME = "staging-selfhost";

/**
 * A STAGING place label (CTO, 3 Dec 2026, wave h4): where the self-hosted staging stack runs, so its
 * public residency answer (`GET /platform/residency`) names the true place of its TEST DATA. Not a data
 * region and not an interim hosting entry: it serves no academy, has no hosting text, no processor policy
 * and no flag, and it is in no list a production page, /trust, residency.json, a legal text or the Oryx
 * import reads (`DATA_REGION_REGISTRY` and `INTERIM_REGION_REGISTRY` never hold it, `interimRegion` and
 * `parseResidencyStatus` never answer it). It is active only for the exact staging self-hosted
 * environment name in its own cloud region (`stagingRegionForEncoreEnv`); its cloud region is refused
 * for every other environment, production above all (`selfhostRegionRefused`).
 */
export interface StagingRegion {
  readonly key: StagingRegionKey;
  /** The operators' label ("EU (Sweden), staging"); the display words are the `residency` namespace's. */
  readonly label: LocalisedName;
  readonly cloud: "aws";
  /** The cloud region the staging stack runs in. */
  readonly cloudRegion: string;
  /** The ONE Encore environment name it is valid for (exact match). */
  readonly envName: typeof STAGING_SELFHOST_ENV_NAME;
  readonly stage: "staging";
  /** Staging holds test data only; this label is never a statement about academy data. */
  readonly testDataOnly: true;
}

/** The staging place labels. One: the staging self-hosted box in AWS EU Stockholm (eu-north-1). */
export const STAGING_REGION_REGISTRY: readonly StagingRegion[] = [
  {
    key: "eu-sweden-staging",
    label: {
      en: "EU (Sweden), staging",
      ar: "الاتحاد الأوروبي (السويد)، بيئة الاختبار",
      ru: "ЕС (Швеция), тестовая среда",
    },
    cloud: "aws",
    cloudRegion: "eu-north-1",
    envName: STAGING_SELFHOST_ENV_NAME,
    stage: "staging",
    testDataOnly: true,
  },
];

/**
 * The staging place a cell runs in: ONLY when `envName` is exactly the staging self-hosted name
 * (`staging-selfhost`) and the host says it runs in that entry's cloud region (`ACADEMORIX_SELFHOST_REGION`,
 * trimmed, any case). Undefined for every other environment (production-selfhost, production-aws, prod,
 * staging-aws, staging, a local run, a name merely containing `staging-selfhost`) and every other region.
 */
export function stagingRegionForEncoreEnv(
  envName: string,
  selfhostRegion: string | null | undefined,
): StagingRegion | undefined {
  const r = selfhostRegion?.trim().toLowerCase();
  if (!r) return undefined;
  return STAGING_REGION_REGISTRY.find((e) => e.envName === envName && e.cloudRegion === r);
}

/**
 * Whether the host region is REFUSED for this environment: it is a staging place's cloud region
 * (eu-north-1) and the environment is not that place's exact staging self-hosted name. Production can
 * never pick a staging place: a cell for which this holds reports no place at all (its public residency
 * answer is "unavailable"), never the staging label and never that region as where academy data is.
 */
export function selfhostRegionRefused(
  envName: string,
  selfhostRegion: string | null | undefined,
): boolean {
  const r = selfhostRegion?.trim().toLowerCase();
  if (!r || !STAGING_REGION_REGISTRY.some((e) => e.cloudRegion === r)) return false;
  return stagingRegionForEncoreEnv(envName, r) === undefined;
}

/* ------------------------------------------ the ONE active runtime region (ACA-3982) */

/**
 * The coded refusal a runtime reader returns when its cell has no active region (ACA-3982): a
 * self-hosted cell whose host region is unset or not a region the model knows. Written out (never
 * computed): it is logged and may reach an Encore response.
 */
export type ActiveRegionRefusal = "region_unknown";

/** The one value of {@link ActiveRegionRefusal}. */
export const ACTIVE_REGION_UNKNOWN: ActiveRegionRefusal = "region_unknown";

/** A cloud region code ("eu-south-1", "me-central-1"); anything else is never an active region. */
const CLOUD_REGION_CODE = /^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/;

/**
 * The ONE active cloud region of a cell (ACA-3982, CTO 3 Dec 2026, cutover-blocking): every runtime
 * region (SES sending, the scan-staging bucket, the video bucket, the region a cell reports, its
 * in-region processors) derives from this answer, never from a hard-coded region.
 *
 * - A self-hosted cell (an exact self-hosted environment name, `isSelfhostEnvName`, or `selfHosted`
 *   when the caller saw the self-host marker): the region its host says it runs in
 *   (`ACADEMORIX_SELFHOST_REGION`, set by `academorix-up` from the stack's `-c region`), trimmed,
 *   any case, and only when the model knows it: the cloud region of a LIVE data region with its own
 *   reviewed hosting words (me-central-1), a SIGNED interim entry's (eu-south-1), or the staging
 *   place's (eu-north-1) for the exact `staging-selfhost` name alone (`selfhostRegionRefused`).
 *   Unset, empty, malformed or any other region: null. ACA-3982 wave r6: a region without its own
 *   reviewed hosting words is never active, so it never borrows another region's: a `planned` or
 *   `coming_soon` region's cloud region (me-south-1) and an unsigned interim entry's (eu-west-3) are
 *   refused. FAIL CLOSED: the caller refuses (email not sent, upload refused,
 *   {@link ACTIVE_REGION_UNKNOWN}); it never falls back to the default region.
 * - Any other cell (Encore Cloud, local, `encore test`): the cloud region of the data region that
 *   serves its environment name (`regionForEncoreEnv` without a host), read from the registry. The
 *   host variable is never read for it.
 */
export function activeCloudRegion(
  envName: string | null | undefined,
  selfhostRegion: string | null | undefined,
  opts: { readonly selfHosted?: boolean; readonly registry?: readonly DataRegion[] } = {},
): string | null {
  const registry = opts.registry ?? DATA_REGION_REGISTRY;
  const name = envName ?? "";
  if (opts.selfHosted !== true && !isSelfhostEnvName(name)) {
    const served =
      registry.find((r) => r.environments.some((e) => e.name === name)) ??
      defaultDataRegion(registry);
    return served.cloudRegion;
  }
  const r = selfhostRegion?.trim().toLowerCase();
  if (!r || !CLOUD_REGION_CODE.test(r)) return null;
  if (selfhostRegionRefused(name, r)) return null;
  if (stagingRegionForEncoreEnv(name, r)) return r;
  if (INTERIM_REGION_REGISTRY.some((e) => isSignedInterimRegion(e) && e.cloudRegion === r))
    return r;
  if (registry.some((d) => d.cloudRegion === r && d.status === "live" && d.hosting !== null))
    return r;
  return null;
}

/**
 * `region` as a cell whose active cloud region is `active` reports it (ACA-3982): the same id,
 * name and status, with `cloudRegion` and every `in_region` processor's location (the file scan)
 * moved to `active`. Null `active` (a self-hosted cell with no known host region) reports no cloud
 * region and no in-region location, never the registry's. `region` itself, the same object, when
 * `active` already is its cloud region.
 *
 * ACA-3982 wave r6: the hosting words belong to `region`'s own cloud region, so a cell moved
 * anywhere else (or nowhere) reports NO hosting words (`hosting: null`), never `region`'s: no region
 * ever reports another region's hosting words. A place with its own words reports them through its
 * own entry (a signed interim entry, `withInterimHosting`).
 */
export function withActiveCloudRegion(region: DataRegion, active: string | null): DataRegion {
  if (active === region.cloudRegion) return region;
  const processors = {} as { [K in ProcessorKey]: ProcessorPolicy };
  for (const key of Object.keys(region.processors) as ProcessorKey[]) {
    const p = region.processors[key];
    processors[key] = p.use === "in_region" ? { ...p, location: active } : p;
  }
  return { ...region, cloudRegion: active, hosting: null, processors };
}

/**
 * Where academy data is hosted, in full: the privacy policy's "International transfers" clause
 * (v1.0 §10). Not the help centre (ACA-2124: help.academorix.com is not served yet).
 */
export const DATA_REGION_HELP_URL = "https://academorix.com/legal/privacy#transfers";

export const isDataRegionId = (v: unknown): v is DataRegionId =>
  typeof v === "string" && (DATA_REGION_IDS as readonly string[]).includes(v);

/** One region by id; undefined for an id the registry does not hold. */
export function dataRegion(id: string): DataRegion | undefined {
  return DATA_REGION_REGISTRY.find((r) => r.id === id);
}

/** The default region (exactly one; `dataRegionRegistryProblems` checks it). */
export function defaultDataRegion(
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
): DataRegion {
  return registry.find((r) => r.default) ?? registry[0]!;
}

/**
 * Regions any UI may show: live ones and the ones coming soon. `planned` regions are left out.
 */
export function shownDataRegions(
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
): DataRegion[] {
  return registry.filter((r) => r.status === "live" || r.status === "coming_soon");
}

/** Regions academies can be created in today. */
export function liveDataRegions(
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
): DataRegion[] {
  return registry.filter((r) => r.status === "live");
}

/**
 * The region an Encore environment serves, by its name. An unknown name (a local run, a test,
 * a preview) belongs to the default region, so with one region every environment is the UAE.
 *
 * A self-hosted environment whose host runs in an interim entry's cloud region (`selfhostRegion`,
 * ACA-3137: production-selfhost in eu-south-1; a signed entry only, ACA-3982 wave r6) reports the
 * served region with the interim entry's cloud region, hosting place and processor policy
 * (`withInterimHosting`). Any other self-hosted environment (ACA-3982) reports its ACTIVE cloud region
 * (`activeCloudRegion`: the host's region when the model knows it, else none) as its `cloudRegion` and
 * in-region processor locations (`withActiveCloudRegion`); away from the served region's own cloud
 * region it reports no hosting words at all (wave r6), never the served region's. So a self-hosted
 * cell with no host region never reports me-central-1. Every environment that is not self-hosted
 * answers exactly as before.
 */
export function regionForEncoreEnv(
  envName: string,
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
  selfhostRegion?: string | null,
): DataRegion {
  const region =
    registry.find((r) => r.environments.some((e) => e.name === envName)) ??
    defaultDataRegion(registry);
  const interim = interimRegionForEncoreEnv(envName, selfhostRegion);
  if (interim) return withInterimHosting(region, interim);
  // ACA-3982: a self-hosted cell's cloud region and in-region processors are its active region
  // (null when the host says nothing the model knows), never the registry's me-central-1.
  return isSelfhostEnvName(envName)
    ? withActiveCloudRegion(region, activeCloudRegion(envName, selfhostRegion, { registry }))
    : region;
}

/** A region's display name in a catalogue locale (English for any other). */
export function dataRegionName(region: DataRegion, locale: string): string {
  return pick(region.name, locale);
}

/**
 * Where a region's data is hosted today, in a catalogue locale (English for any other): the words
 * and the notice line every "Data hosted in" screen shows (ACA-2125). `name` is the place alone
 * ("Milan, Italy", ACA-2872 r4). Null for a region not open.
 */
export function dataRegionHosting(
  region: DataRegion,
  locale: string,
): { country: string; name: string; note: string; stored: string; storedIn: string } | null {
  if (!region.hosting) return null;
  return {
    country: region.hosting.country,
    name: pick(region.hosting.name, locale),
    note: pick(region.hosting.note, locale),
    stored: pick(region.hosting.stored, locale),
    storedIn: pick(region.hosting.storedIn, locale),
  };
}

/** A region's short name ("UAE") for a chip, in a catalogue locale (English for any other). */
export function dataRegionShortName(region: DataRegion, locale: string): string {
  return pick(region.shortName, locale);
}

function pick(names: DataRegion["name"], locale: string): string {
  const lang = locale.slice(0, 2);
  return lang === "ar" ? names.ar : lang === "ru" ? names.ru : names.en;
}

/**
 * What is wrong with a registry ([] = nothing): exactly one default, the default is live, ids
 * unique, every live region has a cloud region, an environment per stage and a production
 * origin, and no Encore environment serves two regions.
 */
export function dataRegionRegistryProblems(registry: readonly DataRegion[]): string[] {
  const out: string[] = [];
  const defaults = registry.filter((r) => r.default);
  if (defaults.length !== 1)
    out.push(`expected exactly one default region, found ${defaults.length}`);
  if (defaults[0] && defaults[0].status !== "live") out.push("the default region must be live");
  const ids = new Set<string>();
  const envs = new Map<string, string>();
  for (const r of registry) {
    if (ids.has(r.id)) out.push(`duplicate region id ${r.id}`);
    ids.add(r.id);
    if (!/^[a-z]{2,8}$/.test(r.id)) out.push(`region id ${r.id} must be 2-8 lowercase letters`);
    for (const e of r.environments) {
      const other = envs.get(e.name);
      if (other && other !== r.id) out.push(`environment ${e.name} serves ${other} and ${r.id}`);
      envs.set(e.name, r.id);
    }
    if (r.status !== "live") continue;
    if (!r.cloudRegion) out.push(`live region ${r.id} has no cloud region`);
    // a live region's chip and sign-up card say where its data is stored (ACA-2543 r4)
    if (!r.hosting) out.push(`live region ${r.id} has no hosting text`);
    if (!r.apiOrigin.production) out.push(`live region ${r.id} has no production API origin`);
    for (const stage of ["staging", "production"] as const)
      if (!r.environments.some((e) => e.stage === stage && e.role === "primary"))
        out.push(`live region ${r.id} has no primary ${stage} environment`);
  }
  return out;
}

// Every outside processor, in one typed list (the Data residency page and /trust read it): see processors.ts.
export * from "./processors";
