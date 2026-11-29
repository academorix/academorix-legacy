import { describe, expect, it } from "vitest";

import { GUIDE_MANIFEST } from "../../generated/guide-manifest";
import { GUIDE_ANCHOR_DEFS, type GuideManifestEntry } from "../guide-anchors";
import {
  ComposeGuideInput,
  GuidePlanWire,
  missingAnchors,
  planGuide,
  type GuidePlan,
} from "../guide-plan";
import { UI_DRAWER_KINDS, UI_ROUTE_IDS } from "../../ui/ui-routes";

const MANIFEST: Record<string, GuideManifestEntry> = {
  "invoices.statusFilter": {
    route: "finance.invoices",
    label: "console.guides.anchor.invoiceStatus",
    permission: "finance.manage",
    write: false,
    apps: ["console"],
  },
  "invoices.sendReminder": {
    route: "finance.invoices",
    label: "console.guides.anchor.sendReminder",
    drawer: "invoice",
    permission: "finance.manage",
    write: true,
    apps: ["console"],
  },
  "header.help": {
    route: null,
    label: "console.guides.anchor.help",
    write: false,
    apps: ["console"],
  },
  "tours.welcome": {
    route: "tours",
    label: "mobile.guides.anchor.welcome",
    write: false,
    apps: ["mobile"],
  },
};

const finance = (p: string) => p === "finance.manage";
const nobody = () => false;

describe("compose_guide plans (plan §15)", () => {
  const input = ComposeGuideInput.parse({
    title: "Send a payment reminder",
    steps: [
      { kind: "navigate", route: "finance.invoices" },
      { kind: "spotlight", anchor: "invoices.statusFilter", text: "Pick Overdue here" },
      { kind: "spotlight", anchor: "invoices.madeUp", text: "Then this" },
      { kind: "spotlight", anchor: "invoices.sendReminder", text: "Press Send reminder" },
    ],
  });

  it("drops an anchor the manifest doesn't have", () => {
    const { plan, dropped } = planGuide(input, { can: finance, manifest: MANIFEST });
    expect(plan.steps.map((s) => s.anchor ?? s.route)).toEqual([
      "finance.invoices",
      "invoices.statusFilter",
      "invoices.sendReminder",
    ]);
    expect(dropped).toEqual([{ index: 2, reason: "unknown_anchor" }]);
  });

  it("drops a step the person has no permission for", () => {
    const { plan, dropped } = planGuide(input, { can: nobody, manifest: MANIFEST });
    expect(plan.steps.map((s) => s.kind)).toEqual(["navigate"]);
    expect(dropped.filter((d) => d.reason === "permission")).toHaveLength(2);
  });

  it("a step on a write control always waits for the person's press", () => {
    const { plan } = planGuide(input, { can: finance, manifest: MANIFEST });
    const send = plan.steps.find((s) => s.anchor === "invoices.sendReminder")!;
    expect(send.kind).toBe("wait_for_action");
    expect(send.drawer).toBe("invoice");
    expect(send.labelKey).toBe("console.guides.anchor.sendReminder");
  });

  it("drops steps for the other app and merges navigates in a row", () => {
    const { plan, dropped } = planGuide(
      {
        title: "Tours",
        steps: [
          { kind: "navigate", route: "home" },
          { kind: "navigate", route: "tours" },
          { kind: "spotlight", anchor: "tours.welcome", text: "Replay it here" },
          { kind: "spotlight", anchor: "header.help", text: "Help" },
        ],
      },
      { can: nobody, app: "mobile", manifest: MANIFEST },
    );
    expect(plan.steps.map((s) => s.anchor ?? s.route)).toEqual(["tours", "tours.welcome"]);
    expect(dropped).toEqual([{ index: 3, reason: "other_app" }]);
  });

  it("refuses more than 8 steps and free-form selectors", () => {
    const step = { kind: "spotlight", anchor: "header.help", text: "x" };
    expect(
      ComposeGuideInput.safeParse({
        title: "Too long",
        steps: Array.from({ length: 9 }, () => ({ ...step })),
      }).success,
    ).toBe(false);
    expect(
      ComposeGuideInput.safeParse({
        title: "Selector",
        steps: [{ kind: "spotlight", anchor: "#root > button", text: "x" }],
      }).success,
    ).toBe(false);
  });

  it("finds a saved guide's anchors that no longer exist", () => {
    const plan = GuidePlanWire.parse({
      title: "Old",
      steps: [
        { kind: "spotlight", route: null, anchor: "header.help", text: "Help" },
        { kind: "spotlight", route: null, anchor: "header.gone", text: "Gone" },
      ],
    });
    expect(missingAnchors(plan as GuidePlan, MANIFEST)).toEqual(["header.gone"]);
  });
});

describe("the generated manifest", () => {
  it("names only defined anchors (or sidebar routes) with real routes and drawers", () => {
    const entries = Object.entries(GUIDE_MANIFEST);
    const ids = entries.map(([id]) => id);
    for (const id of ids.filter((x) => x.startsWith("nav."))) {
      expect(UI_ROUTE_IDS).toContain(id.slice(4));
    }
    for (const id of ids.filter((x) => !x.startsWith("nav."))) {
      expect(Object.hasOwn(GUIDE_ANCHOR_DEFS, id)).toBe(true);
    }
    for (const [, e] of entries) {
      for (const route of e.route ? [e.route] : []) expect(UI_ROUTE_IDS).toContain(route);
      for (const drawer of e.drawer ? [e.drawer] : []) expect(UI_DRAWER_KINDS).toContain(drawer);
      expect(e.apps.length).toBeGreaterThan(0);
    }
  });
});
