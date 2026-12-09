import {
  DATA_REGION_REGISTRY,
  ERROR_CODES,
  hostedRegistry,
  LEGAL_VERSION,
  PROCESSOR_CATALOGUE,
  regionForEncoreEnv,
  type DataRegion,
  type ProcessorEntry,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { approvedRoutes } from "../../../../platform/ai/src/modules/ai/functions/bedrock-route-gate.function";
import {
  AI_CHANNEL_PROVIDERS,
  aiDataFlow,
  aiResidencyVerdict,
  ASSISTANT_CHANNELS,
  channelRefusal,
  isAssistantChannel,
  OWN_INFERENCE_SURFACES,
  placeOf,
  RESIDENCY_CODE,
  RESIDENCY_MESSAGE,
  RESIDENCY_REFUSALS,
  regionInferenceRoutes,
  type AiSurface,
  type ChannelProviderRecord,
  type ResidencyRefusal,
} from "../modules/ai_consent/functions/residency";

/*
 * ACA-2747: the one residency function, as a table. Pure: no Encore, no database. The registry
 * and the processor register are the real ones unless a case needs a stand-in (a confirmed
 * WhatsApp place, a US cell, a closed region), built by copying the real rows.
 */

const uae = DATA_REGION_REGISTRY.find((r) => r.id === "uae");
if (!uae) throw new Error("the registry has no uae region");

const ALL_SURFACES: readonly AiSurface[] = [
  "chat",
  "capability",
  "mcp",
  "channel",
  "brief",
  "workflow",
];

const reasonOf = (v: ReturnType<typeof aiResidencyVerdict>): ResidencyRefusal | null =>
  v.allowed ? null : v.reason;

/** The real register with WhatsApp's place confirmed as `us` (a stand-in for ACA-1088). */
const withWhatsappIn = (where: ProcessorEntry["where"], location: string | null) =>
  PROCESSOR_CATALOGUE.map((p) => (p.key === "whatsapp" ? { ...p, where, location } : p));

const confirmed = withWhatsappIn("us", null);
const whatsappRecord = (over: Partial<ChannelProviderRecord> = {}): ChannelProviderRecord => ({
  channel: "whatsapp",
  processorKey: "whatsapp",
  place: "us",
  recordedAt: "2026-11-29T08:00:00.000Z",
  ...over,
});

const base = { academyRegion: "uae", servedRegion: "uae" } as const;

describe("region (rule 1 and 2): an unknown region is refused on every surface", () => {
  const unknown: readonly (string | null | undefined)[] = [
    "unknown",
    "",
    null,
    undefined,
    "us",
    "UAE",
    " uae",
    "eu-north-1",
  ];
  for (const surface of ALL_SURFACES)
    for (const region of unknown)
      it(`${surface}: region ${JSON.stringify(region)} → region_unknown`, () => {
        const v = aiResidencyVerdict({ surface, academyRegion: region, servedRegion: "uae" });
        expect(reasonOf(v)).toBe("region_unknown");
        expect(v.allowed ? "" : v.code).toBe("assistant_residency_region_unknown");
      });

  it("a registry region that is not open (ksa coming soon, bhr planned) is refused", () => {
    for (const id of ["ksa", "bhr"])
      expect(
        reasonOf(aiResidencyVerdict({ surface: "chat", academyRegion: id, servedRegion: id })),
      ).toBe("region_not_open");
  });

  it("a live region without a hosting place is refused: storage must be in our region", () => {
    const noHosting: DataRegion[] = DATA_REGION_REGISTRY.map((r) =>
      r.id === "uae" ? { ...r, hosting: null } : r,
    );
    expect(reasonOf(aiResidencyVerdict({ surface: "mcp", ...base }, { registry: noHosting }))).toBe(
      "region_not_open",
    );
  });
});

describe("storage (rule 3): the serving cell is the academy's own region", () => {
  for (const surface of ALL_SURFACES)
    it(`${surface}: a uae academy served by another cell is refused`, () => {
      expect(
        reasonOf(aiResidencyVerdict({ surface, academyRegion: "uae", servedRegion: "ksa" })),
      ).toBe("storage_elsewhere");
    });
});

describe("inference (rule 4): approved providers in approved Regions only", () => {
  it("today (legal v1.0.1, uae): the Claude API in the US and Bedrock in eu-north-1", () => {
    const v = aiResidencyVerdict({ surface: "chat", ...base });
    expect(v.allowed).toBe(true);
    expect(v.allowed ? v.routes.map((r) => `${r.provider}@${r.location}`) : []).toEqual([
      "anthropic@us",
      "bedrock@eu-north-1",
    ]);
  });

  it("the routes are the legal allow-list narrowed by the region's processor policy", () => {
    expect(regionInferenceRoutes(uae, LEGAL_VERSION)).toEqual(approvedRoutes(LEGAL_VERSION));
    const bedrockOff: DataRegion = {
      ...uae,
      processors: { ...uae.processors, bedrock: { use: "off", location: null, note: "test" } },
    };
    expect(regionInferenceRoutes(bedrockOff, LEGAL_VERSION).map((r) => r.provider)).toEqual([
      "anthropic",
    ]);
    const elsewhere: DataRegion = {
      ...uae,
      processors: {
        ...uae.processors,
        bedrock: { use: "abroad_exception", location: "eu-west-1", note: "test" },
      },
    };
    expect(regionInferenceRoutes(elsewhere, LEGAL_VERSION).map((r) => r.provider)).toEqual([
      "anthropic",
    ]);
  });

  it("a known route outside the approved list is refused", () => {
    for (const inference of [
      { provider: "bedrock", location: "eu-west-1" },
      { provider: "bedrock", location: "us-east-1" },
      { provider: "anthropic", location: "global" },
      { provider: "anthropic", location: "eu-north-1" },
    ] as const)
      expect(reasonOf(aiResidencyVerdict({ surface: "chat", ...base, inference }))).toBe(
        "provider_not_approved",
      );
    expect(
      aiResidencyVerdict({
        surface: "capability",
        ...base,
        inference: { provider: "bedrock", location: " eu-north-1 " },
      }).allowed,
    ).toBe(true);
  });

  it("an unknown or malformed legal version stops every surface that runs our model", () => {
    for (const legalVersion of ["9.9.9", "1.0.9", "", null, "v1"])
      for (const surface of OWN_INFERENCE_SURFACES)
        expect(reasonOf(aiResidencyVerdict({ surface, ...base }, { legalVersion }))).toBe(
          "legal_version_unknown",
        );
  });

  it("1.0.3, which 1.0.4 supersedes, is still accepted (ACA-3953)", () => {
    for (const surface of OWN_INFERENCE_SURFACES) {
      const reason = reasonOf(aiResidencyVerdict({ surface, ...base }, { legalVersion: "1.0.3" }));
      expect(reason).not.toBe("legal_version_unknown");
      expect(reason).toBe(
        reasonOf(aiResidencyVerdict({ surface, ...base }, { legalVersion: LEGAL_VERSION })),
      );
    }
  });

  it("a region whose policy turns every AI provider off has no approved provider", () => {
    const off: DataRegion[] = DATA_REGION_REGISTRY.map((r) =>
      r.id === "uae"
        ? {
            ...r,
            processors: {
              ...r.processors,
              anthropic: { use: "off", location: null, note: "test" },
              bedrock: { use: "off", location: null, note: "test" },
            },
          }
        : r,
    );
    expect(reasonOf(aiResidencyVerdict({ surface: "brief", ...base }, { registry: off }))).toBe(
      "no_approved_provider",
    );
  });

  it("MCP runs no model of ours: the legal list does not apply, the region still does", () => {
    expect(aiResidencyVerdict({ surface: "mcp", ...base }, { legalVersion: "9.9.9" }).allowed).toBe(
      true,
    );
    expect(
      reasonOf(
        aiResidencyVerdict({ surface: "mcp", academyRegion: "unknown", servedRegion: "uae" }),
      ),
    ).toBe("region_unknown");
  });
});

describe("channels (rule 5): a provider on the register, at a confirmed place, recorded", () => {
  it("every channel names a provider and a pending step; the guard knows the four channels", () => {
    expect(Object.keys(AI_CHANNEL_PROVIDERS).sort()).toEqual([...ASSISTANT_CHANNELS].sort());
    for (const c of ASSISTANT_CHANNELS) {
      expect(AI_CHANNEL_PROVIDERS[c].channel).toBe(c);
      expect(AI_CHANNEL_PROVIDERS[c].name.length).toBeGreaterThan(3);
      expect(AI_CHANNEL_PROVIDERS[c].pending).toMatch(/ACA-\d+/);
      expect(isAssistantChannel(c)).toBe(true);
    }
    for (const bad of ["sms", "WhatsApp", "", 1, null]) expect(isAssistantChannel(bad)).toBe(false);
  });

  it("today: WhatsApp's place is unconfirmed, the other three are not on the register", () => {
    expect(channelRefusal("whatsapp", whatsappRecord({ place: "unconfirmed" }))).toBe(
      "channel_location_unconfirmed",
    );
    for (const c of ["telegram", "email", "apple"] as const)
      expect(channelRefusal(c, null)).toBe("channel_provider_not_in_register");
    expect(channelRefusal("sms", null)).toBe("channel_provider_not_in_register");
  });

  it("a confirmed provider still needs the academy's record of it", () => {
    expect(channelRefusal("whatsapp", null, confirmed)).toBe("channel_provider_not_recorded");
    expect(channelRefusal("whatsapp", whatsappRecord(), confirmed)).toBeNull();
    // A record for another channel is not this channel's record.
    expect(
      channelRefusal("whatsapp", { ...whatsappRecord(), channel: "telegram" }, confirmed),
    ).toBe("channel_provider_not_recorded");
  });

  it("a provider or place that changed since the record pauses the channel", () => {
    expect(channelRefusal("whatsapp", whatsappRecord({ place: "eu" }), confirmed)).toBe(
      "channel_provider_changed",
    );
    expect(channelRefusal("whatsapp", whatsappRecord({ processorKey: "twilio" }), confirmed)).toBe(
      "channel_provider_changed",
    );
    const moved = withWhatsappIn("eu", "eu-west-1");
    expect(placeOf({ where: "eu", location: "eu-west-1" })).toBe("eu:eu-west-1");
    expect(channelRefusal("whatsapp", whatsappRecord(), moved)).toBe("channel_provider_changed");
    expect(channelRefusal("whatsapp", whatsappRecord({ place: "eu:eu-west-1" }), moved)).toBeNull();
  });

  it("a channel message needs its channel; the region rules come first", () => {
    expect(reasonOf(aiResidencyVerdict({ surface: "channel", ...base }))).toBe(
      "channel_provider_not_recorded",
    );
    expect(
      reasonOf(
        aiResidencyVerdict(
          {
            surface: "channel",
            academyRegion: "unknown",
            servedRegion: "uae",
            channel: { channel: "whatsapp", record: whatsappRecord() },
          },
          { catalogue: confirmed },
        ),
      ),
    ).toBe("region_unknown");
    expect(
      aiResidencyVerdict(
        { surface: "channel", ...base, channel: { channel: "whatsapp", record: whatsappRecord() } },
        { catalogue: confirmed },
      ).allowed,
    ).toBe(true);
    // A brief delivered on a channel is checked for both.
    expect(
      reasonOf(
        aiResidencyVerdict({
          surface: "brief",
          ...base,
          channel: { channel: "telegram", record: null },
        }),
      ),
    ).toBe("channel_provider_not_in_register");
  });
});

describe("children (rule 6): the academy's switch and the guardian's consent", () => {
  it("no child in the call: the switch is not asked", () => {
    expect(
      aiResidencyVerdict({
        surface: "chat",
        ...base,
        children: { sent: 0, withoutConsent: 0, academySwitchOn: false },
      }).allowed,
    ).toBe(true);
  });

  it("a child's data with the academy's switch off is refused", () => {
    expect(
      reasonOf(
        aiResidencyVerdict({
          surface: "brief",
          ...base,
          children: { sent: 2, withoutConsent: 0, academySwitchOn: false },
        }),
      ),
    ).toBe("children_switch_off");
  });

  it("one child without a guardian's AI consent refuses the call", () => {
    for (const kids of [
      { sent: 3, withoutConsent: 1, academySwitchOn: true },
      { sent: 0, withoutConsent: 1, academySwitchOn: true },
    ])
      expect(reasonOf(aiResidencyVerdict({ surface: "workflow", ...base, children: kids }))).toBe(
        "children_consent_missing",
      );
    expect(
      aiResidencyVerdict({
        surface: "workflow",
        ...base,
        children: { sent: 3, withoutConsent: 0, academySwitchOn: true },
      }).allowed,
    ).toBe(true);
  });
});

describe("codes and wording", () => {
  it("every refusal has a registered error code and a sentence with no placeholder", () => {
    for (const r of RESIDENCY_REFUSALS) {
      expect((ERROR_CODES as readonly string[]).includes(RESIDENCY_CODE[r])).toBe(true);
      expect(RESIDENCY_CODE[r]).toBe(`assistant_residency_${r}`);
      expect(RESIDENCY_MESSAGE[r]).toMatch(/^[A-Z][^{}]+[a-zI]$/);
    }
    expect(Object.keys(RESIDENCY_CODE).sort()).toEqual([...RESIDENCY_REFUSALS].sort());
  });

  it("the wording follows the owner's ruling: approved providers, never a fixed country", () => {
    // ACA-2623: "AI processing by our approved AI providers in the EU or US"; no Ireland or Sweden.
    const all = Object.values(RESIDENCY_MESSAGE).join(" ");
    expect(all).not.toMatch(/Ireland|Sweden|Stockholm|Dublin|Qatar|UAE/);
    expect(RESIDENCY_MESSAGE.provider_not_approved).toMatch(
      /approved providers in approved Regions/,
    );
  });
});

describe("where AI data goes (the admin view)", () => {
  it("today's uae academy: storage in the hosting place, two routes, every channel off", () => {
    const flow = aiDataFlow({
      academyRegion: "uae",
      servedRegion: "uae",
      records: [],
      academySwitchOn: true,
    });
    expect(flow.region).toMatchObject({ id: "uae", known: true, open: true, servedHere: true });
    expect(flow.storage?.country).toBe(uae.hosting?.country);
    expect(flow.storage?.name.en).toBe(uae.hosting?.name.en);
    expect(flow.inference.map((r) => r.provider)).toEqual(["anthropic", "bedrock"]);
    expect(flow.channels.map((c) => c.channel)).toEqual([...ASSISTANT_CHANNELS]);
    expect(flow.channels.every((c) => !c.allowed)).toBe(true);
    expect(flow.channels.find((c) => c.channel === "whatsapp")).toMatchObject({
      inRegister: true,
      where: "unconfirmed",
      refusal: "channel_location_unconfirmed",
    });
    expect(flow.channels.find((c) => c.channel === "apple")).toMatchObject({
      inRegister: false,
      where: null,
      refusal: "channel_provider_not_in_register",
    });
    expect(flow.children).toEqual({ academySwitchOn: true, guardianConsentRequired: true });
    expect(flow.chat).toEqual({ allowed: true, refusal: null });
    expect(flow.legalVersion).toBe(LEGAL_VERSION);
  });

  it("an interim EU cell (ACA-3137) shows its own storage place, Milan, never Doha", () => {
    const home = aiDataFlow({
      academyRegion: "uae",
      servedRegion: "uae",
      records: [],
      academySwitchOn: true,
    });
    // ACA-3982 wave r6: eu-west-3 (unsigned) is no interim cell: never Paris (see the test below)
    for (const [host, country, place] of [["eu-south-1", "IT", "Helsinki, Finland"]] as const) {
      const cell = regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, host);
      const flow = aiDataFlow(
        { academyRegion: "uae", servedRegion: cell.id, records: [], academySwitchOn: true },
        { registry: hostedRegistry(cell) },
      );
      expect(flow.storage).toEqual({ country, name: cell.hosting!.name });
      expect(flow.storage?.name.en).toBe(place);
      expect(JSON.stringify(flow.storage)).not.toMatch(/Doha|Qatar/);
      // the same answer otherwise: region, routes, channels and the chat verdict
      expect(flow.region).toEqual(home.region);
      expect(flow.inference).toEqual(home.inference);
      expect(flow.chat).toEqual(home.chat);
      expect(flow.channels).toEqual(home.channels);
    }
    // not interim: the registry itself, object for object
    expect(hostedRegistry(DATA_REGION_REGISTRY[0]!)).toBe(DATA_REGION_REGISTRY);
  });

  it("ACA-3982 wave r6: a cell in eu-west-3 (unsigned) is no interim cell and never names Paris", () => {
    const cell = regionForEncoreEnv("production-selfhost", DATA_REGION_REGISTRY, "eu-west-3");
    expect(cell.interim).toBeUndefined();
    expect(cell.hosting).toBeNull();
    expect(cell.cloudRegion).toBeNull();
    const flow = aiDataFlow(
      { academyRegion: "uae", servedRegion: cell.id, records: [], academySwitchOn: true },
      { registry: hostedRegistry(cell) },
    );
    expect(JSON.stringify(flow.storage)).not.toMatch(/Paris|France/);
  });

  it("a recorded, confirmed WhatsApp shows as allowed with its record time", () => {
    const flow = aiDataFlow(
      {
        academyRegion: "uae",
        servedRegion: "uae",
        records: [whatsappRecord()],
        academySwitchOn: false,
      },
      { catalogue: confirmed },
    );
    expect(flow.channels.find((c) => c.channel === "whatsapp")).toMatchObject({
      allowed: true,
      refusal: null,
      recordedAt: "2026-11-29T08:00:00.000Z",
    });
    expect(flow.children.academySwitchOn).toBe(false);
  });

  it("an unknown region shows nothing as a destination and the chat as refused", () => {
    const flow = aiDataFlow({
      academyRegion: "unknown",
      servedRegion: "uae",
      records: [whatsappRecord()],
      academySwitchOn: true,
    });
    expect(flow.region).toMatchObject({ known: false, open: false, servedHere: false, name: null });
    expect(flow.storage).toBeNull();
    expect(flow.inference).toEqual([]);
    expect(flow.chat).toEqual({ allowed: false, refusal: "region_unknown" });
    expect(flow.channels.every((c) => c.refusal === "region_unknown")).toBe(true);
  });

  it("a long or odd region word is cut, never echoed whole", () => {
    const flow = aiDataFlow({
      academyRegion: "x".repeat(200),
      servedRegion: "uae",
      records: [],
      academySwitchOn: true,
    });
    expect(flow.region.id.length).toBeLessThanOrEqual(20);
    expect(
      aiDataFlow({ academyRegion: null, servedRegion: "uae", records: [], academySwitchOn: true })
        .region.id,
    ).toBe("unknown");
  });
});
