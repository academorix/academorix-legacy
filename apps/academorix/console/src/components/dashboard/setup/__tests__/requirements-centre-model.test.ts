/*
 * ACA-2585: the console Requirements centre's rules. Each agreement is its own row and its own
 * acceptance (the terms and the DPA independently); nothing reads as accepted without the server's
 * acceptance of the version in force; a version change asks again; Accept is offered only on the
 * server's `canAccept`; the acceptance sends exactly the version, language and hash shown (never a
 * version the client made up); and a deep link (`#terms`, `#safeguarding_lead`) names its row.
 * The safeguarding lead row (ACA-2881) opens its drawer only on the server's `canNominate`: to ask
 * someone while the item is open, or to see the open request; it never links to Users and roles.
 * ACA-2886: lead and deputy requests wait side by side; a finished row names its holders and offers
 * Change, never as the accent action.
 * ACA-3101 (CTO ruling 2 Dec): branch leads only (the server's `academyWide: false` on a done item)
 * show the row as a to-do that is not required to go live, linking to the DSL rota; a root lead is
 * fully done (no to-do); no lead stays a go-live blocker.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type {
  GoLiveAgreement,
  GoLiveAgreementAcceptance,
  GoLiveRequirementItem,
  GoLiveRequirements,
} from "@academorix/api";
import type { AgreementKind, RequirementKey } from "@academorix/domain";

import {
  academyWideTodo,
  acceptInput,
  actionOf,
  agreementState,
  centreRows,
  DSL_ROTA_HREF,
  deepLinkTarget,
  documentFor,
  documentHref,
  filterOf,
  groupOf,
  hashKey,
  LEAD_ITEM,
  leadDrawerHref,
  primaryKey,
  signerNameOk,
  summaryOf,
  visibleRows,
  type LeadFacts,
} from "../requirements-centre-model.ts";

const SHA_EN = "a".repeat(64);
const SHA_AR = "b".repeat(64);

function agreement(kind: AgreementKind, over: Partial<GoLiveAgreement> = {}): GoLiveAgreement {
  return {
    kind,
    status: "todo",
    version: "2.0",
    available: true,
    documents: [
      { locale: "en", sha256: SHA_EN, path: `/legal/${kind}` },
      { locale: "ar", sha256: SHA_AR, path: `/legal/${kind}` },
    ],
    acceptance: null,
    renewal: null,
    orderForm: kind === "founding_agreement",
    ...over,
  };
}

function accepted(kind: AgreementKind, version = "2.0"): GoLiveAgreementAcceptance {
  return {
    kind,
    version,
    locale: "en",
    documentSha256: SHA_EN,
    signerName: "Layla Haddad",
    signerRole: "owner",
    method: "click_through",
    authority: "console_role",
    supersedesVersion: null,
    acceptedAt: "2026-11-12T09:00:00.000Z",
    orderForm: false,
  };
}

function item(
  key: RequirementKey,
  status: GoLiveRequirementItem["status"] = "todo",
  gates = true,
): GoLiveRequirementItem {
  return {
    key,
    source: "derived",
    gates,
    status,
    reason: null,
    submittedAt: null,
    decidedAt: null,
    detail: null,
  };
}

function page(over: Partial<GoLiveRequirements> = {}): GoLiveRequirements {
  const agreements = over.agreements ?? [
    agreement("terms"),
    agreement("dpa"),
    agreement("privacy_notice"),
  ];
  return {
    kind: "academy",
    verified: false,
    verifiedAt: null,
    foundingOffer: false,
    gate: { open: false, blocked: ["agreements"], firstOpen: "terms" },
    items: [
      ...agreements.map((a) => item(a.kind, a.acceptance ? "done" : "todo")),
      item("trade_licence"),
      item("owner_identity"),
      item("sms_sender_name", "todo", false),
      item("staff_background_checks", "todo", false),
      item("safeguarding_lead"),
    ],
    canAccept: true,
    ...over,
    agreements,
  };
}

const rowOf = (p: GoLiveRequirements, k: RequirementKey) => {
  const r = centreRows(p).find((x) => x.key === k);
  if (!r) throw new Error(`no row ${k}`);
  return r;
};

describe("nothing is pre-ticked", () => {
  it("an academy that accepted nothing has every agreement to do, each with its own Accept", () => {
    const rows = centreRows(page());
    for (const k of ["terms", "dpa", "privacy_notice"] as const) {
      const r = rowOf(page(), k);
      assert.equal(r.state, "todo");
      assert.deepEqual(r.action, { kind: "accept", renewal: false });
    }
    assert.equal(rows.filter((r) => r.state === "done").length, 0);
  });

  it("a status word alone never ticks an agreement: only an acceptance does", () => {
    // The item says done, but the agreement has no acceptance for the version in force.
    const p = page({ agreements: [agreement("terms", { status: "done" })] });
    p.items = p.items.map((i) => (i.key === "terms" ? { ...i, status: "done" } : i));
    assert.equal(rowOf(p, "terms").state, "todo");
  });
});

describe("the terms and the DPA are separate acceptances", () => {
  it("accepting the terms leaves the DPA to do, with its own action", () => {
    const p = page({
      agreements: [
        agreement("terms", { acceptance: accepted("terms"), status: "done" }),
        agreement("dpa"),
        agreement("privacy_notice"),
      ],
    });
    assert.equal(rowOf(p, "terms").state, "done");
    assert.equal(rowOf(p, "terms").action, null);
    assert.equal(rowOf(p, "dpa").state, "todo");
    assert.deepEqual(rowOf(p, "dpa").action, { kind: "accept", renewal: false });
  });

  it("accepting the DPA leaves the terms to do", () => {
    const p = page({
      agreements: [
        agreement("terms"),
        agreement("dpa", { acceptance: accepted("dpa"), status: "done" }),
        agreement("privacy_notice"),
      ],
    });
    assert.equal(rowOf(p, "terms").state, "todo");
    assert.equal(rowOf(p, "dpa").state, "done");
  });

  it("an acceptance is sent for one agreement only, with that agreement's own document", () => {
    const terms = agreement("terms");
    const dpa = agreement("dpa", {
      documents: [{ locale: "en", sha256: "c".repeat(64), path: "/legal/dpa" }],
    });
    const a = acceptInput(terms, documentFor(terms, "en"), " Layla Haddad ");
    const b = acceptInput(dpa, documentFor(dpa, "en"), "Layla Haddad");
    assert.deepEqual(a, {
      kind: "terms",
      version: "2.0",
      locale: "en",
      documentSha256: SHA_EN,
      signerName: "Layla Haddad",
    });
    assert.equal(b?.kind, "dpa");
    assert.equal(b?.documentSha256, "c".repeat(64));
  });
});

describe("a version change asks again", () => {
  it("only an earlier version accepted: to do again, as a renewal", () => {
    const p = page({
      agreements: [
        agreement("terms", {
          version: "2.1",
          renewal: { previousVersion: "2.0", previousAcceptedAt: "2026-11-01T08:00:00.000Z" },
        }),
        agreement("dpa"),
        agreement("privacy_notice"),
      ],
    });
    const r = rowOf(p, "terms");
    assert.equal(r.state, "redo");
    assert.deepEqual(r.action, { kind: "accept", renewal: true });
    assert.equal(filterOf(r.state), "needs");
  });

  it("the renewal sends the version in force, never the one accepted before", () => {
    const a = agreement("terms", {
      version: "2.1",
      renewal: { previousVersion: "2.0", previousAcceptedAt: "2026-11-01T08:00:00.000Z" },
    });
    assert.equal(acceptInput(a, documentFor(a, "en"), "Layla Haddad")?.version, "2.1");
  });

  it("an agreement not published yet can't be accepted and says it is waiting (no button)", () => {
    const a = agreement("founding_agreement", { version: null, available: false, documents: [] });
    assert.equal(agreementState(a), "unavailable");
    assert.equal(actionOf("founding_agreement", "unavailable", true), null);
    assert.equal(acceptInput(a, documentFor(a, "en"), "Layla Haddad"), null);
    assert.equal(filterOf("unavailable"), "waiting");
  });
});

describe("the acceptance carries only what the page showed (mutation tests)", () => {
  const a = agreement("terms");
  it("the reader's language picks its document; another language falls back to the first", () => {
    assert.equal(documentFor(a, "ar")?.sha256, SHA_AR);
    assert.equal(documentFor(a, "en-GB")?.sha256, SHA_EN);
    assert.equal(documentFor(a, "ru")?.sha256, SHA_EN);
  });
  it("a document that isn't one of the agreement's is refused (no forged hash leaves the client)", () => {
    assert.equal(
      acceptInput(a, { locale: "en", sha256: "f".repeat(64), path: "/legal/terms" }, "Layla"),
      null,
    );
    assert.equal(acceptInput(a, { locale: "ar", sha256: SHA_EN, path: "/x" }, "Layla"), null);
  });
  it("no version, or not available, sends nothing", () => {
    assert.equal(acceptInput({ ...a, version: null }, documentFor(a, "en"), "Layla"), null);
    assert.equal(acceptInput({ ...a, available: false }, documentFor(a, "en"), "Layla"), null);
    assert.equal(acceptInput(a, null, "Layla"), null);
  });
  it("the typed name is checked for length (the server checks again)", () => {
    assert.equal(signerNameOk(""), false);
    assert.equal(signerNameOk(" a "), false);
    assert.equal(signerNameOk("Al"), true);
    assert.equal(signerNameOk("x".repeat(120)), true);
    assert.equal(signerNameOk("x".repeat(121)), false);
  });
});

describe("who may accept is the server's answer", () => {
  it("canAccept false: no Accept anywhere, though the agreements stay to do", () => {
    const p = page({ canAccept: false });
    for (const k of ["terms", "dpa", "privacy_notice"] as const) {
      assert.equal(rowOf(p, k).state, "todo");
      assert.equal(rowOf(p, k).action, null);
    }
  });
  it("other items keep their links (the page they lead to checks its own permission)", () => {
    const p = page({ canAccept: false });
    assert.deepEqual(rowOf(p, "sms_sender_name").action, {
      kind: "link",
      to: "/settings/notifications",
    });
    assert.deepEqual(rowOf(p, "trade_licence").action, { kind: "documents" });
  });
});

describe("naming the safeguarding lead (ACA-2881)", () => {
  const none = { lead: null, deputy: null };
  const can: LeadFacts = { canNominate: true, open: [], current: none };
  const waiting: LeadFacts = {
    canNominate: true,
    open: [{ nomineeName: "Reem Haddad", expiresAt: "2026-12-07T10:00:00.000Z", position: "lead" }],
    current: none,
  };
  const lead = (p: GoLiveRequirements, l: LeadFacts | null) => {
    const r = centreRows(p, l).find((x) => x.key === "safeguarding_lead");
    if (!r) throw new Error("no safeguarding lead row");
    return r;
  };

  it("an owner or admin who may ask gets Name someone while the item is open", () => {
    for (const s of ["todo", "changes_requested", "rejected"] as const) {
      const p = page();
      const r = lead({ ...p, items: [item("safeguarding_lead", s)] }, can);
      assert.deepEqual(r.action, { kind: "name", pending: false, change: false }, s);
      assert.deepEqual(r.leadRequests, []);
    }
  });

  it("nobody who may not ask (or before the answer loads) gets an action, never a link elsewhere", () => {
    for (const l of [
      null,
      { canNominate: false, open: [], current: none },
      { ...waiting, canNominate: false },
    ])
      assert.equal(lead(page(), l).action, null);
    for (const r of centreRows(page(), can))
      if (r.action?.kind === "link") assert.notEqual(r.action.to, "/settings/users");
  });

  it("an open request shows who was asked and opens the drawer to see or cancel it", () => {
    const r = lead(page(), waiting);
    assert.deepEqual(r.action, { kind: "name", pending: true, change: false });
    assert.deepEqual(r.leadRequests, waiting.open);
    assert.equal(r.state, "todo");
    // Even once a lead exists (a Change waiting), the open request stays reachable.
    const p = page();
    const done = lead({ ...p, items: [item("safeguarding_lead", "done")] }, waiting);
    assert.deepEqual(done.action, { kind: "name", pending: true, change: false });
  });

  it("only the safeguarding lead row carries requests and holders", () => {
    for (const r of centreRows(page(), waiting)) {
      assert.equal(r.leadRequests.length > 0, r.key === "safeguarding_lead");
      assert.equal(r.leadHolders !== null, r.key === "safeguarding_lead");
    }
  });

  it("Name someone can be the page's accent action; a request waiting for an answer never is", () => {
    const p = page({ canAccept: false });
    const only = {
      ...p,
      items: [item("safeguarding_lead"), item("sms_sender_name", "todo", false)],
    };
    assert.equal(primaryKey(centreRows(only, can)), "safeguarding_lead");
    assert.equal(primaryKey(centreRows(only, waiting)), "sms_sender_name");
    assert.equal(
      primaryKey(centreRows({ ...p, items: [item("safeguarding_lead")] }, waiting)),
      null,
    );
  });

  it("a lead and a deputy request wait side by side, each on its own line", () => {
    const both: LeadFacts = {
      ...waiting,
      open: [
        ...waiting.open,
        { nomineeName: "Omar Saleh", expiresAt: "2026-12-07T10:00:00.000Z", position: "deputy" },
      ],
    };
    const r = lead(page(), both);
    assert.deepEqual(
      r.leadRequests.map((x) => x.position),
      ["lead", "deputy"],
    );
    assert.deepEqual(r.action, { kind: "name", pending: true, change: false });
  });

  it("the drawer's address carries the item id only", () => {
    assert.equal(leadDrawerHref(), "/settings/requirements?item=safeguarding-lead");
    assert.equal(LEAD_ITEM, "safeguarding-lead");
  });
});

describe("Change on a finished safeguarding lead row (ACA-2886)", () => {
  const held: LeadFacts = {
    canNominate: true,
    open: [],
    current: { lead: "Sara Khalil", deputy: "Yousef Amin" },
  };
  const rowOfLead = (l: LeadFacts | null, state: GoLiveRequirementItem["status"] = "done") => {
    const p = page();
    const r = centreRows({ ...p, items: [item("safeguarding_lead", state)] }, l).find(
      (x) => x.key === "safeguarding_lead",
    );
    if (!r) throw new Error("no safeguarding lead row");
    return r;
  };

  it("a done row offers Change to an owner or admin who may ask", () => {
    const r = rowOfLead(held);
    assert.equal(r.state, "done");
    assert.deepEqual(r.action, { kind: "name", pending: false, change: true });
  });

  it("the row carries who holds the lead and the deputy", () => {
    assert.deepEqual(rowOfLead(held).leadHolders, held.current);
  });

  it("Change is never offered to someone who may not ask", () => {
    assert.equal(rowOfLead({ ...held, canNominate: false }).action, null);
    assert.equal(rowOfLead(null).action, null);
  });

  it("while a replacement waits, the row shows the request, not Change (the lead stays)", () => {
    const r = rowOfLead({
      ...held,
      open: [
        { nomineeName: "Mona Saeed", expiresAt: "2026-12-07T10:00:00.000Z", position: "lead" },
      ],
    });
    assert.deepEqual(r.action, { kind: "name", pending: true, change: false });
    assert.deepEqual(r.leadHolders, held.current);
  });

  it("Change is never the page's accent action", () => {
    const p = page({ canAccept: false });
    const rows = centreRows(
      { ...p, items: [item("safeguarding_lead", "done"), item("sms_sender_name", "todo", false)] },
      held,
    );
    assert.equal(primaryKey(rows), "sms_sender_name");
    assert.equal(
      primaryKey(centreRows({ ...p, items: [item("safeguarding_lead", "done")] }, held)),
      null,
    );
  });
});

describe("deep links open their item", () => {
  it("#terms names the terms and opens its acceptance when it is to do", () => {
    assert.deepEqual(deepLinkTarget("#terms", centreRows(page())), {
      key: "terms",
      openAccept: true,
    });
  });
  it("#safeguarding_lead names the safeguarding lead row (no dialog)", () => {
    assert.deepEqual(deepLinkTarget("#safeguarding_lead", centreRows(page())), {
      key: "safeguarding_lead",
      openAccept: false,
    });
  });
  it("an accepted agreement, or a reader who may not accept, opens the row only", () => {
    const done = page({
      agreements: [agreement("terms", { acceptance: accepted("terms") })],
    });
    assert.deepEqual(deepLinkTarget("#terms", centreRows(done)), {
      key: "terms",
      openAccept: false,
    });
    assert.deepEqual(deepLinkTarget("#dpa", centreRows(page({ canAccept: false }))), {
      key: "dpa",
      openAccept: false,
    });
  });
  it("anything that isn't a requirement the academy owes opens nothing", () => {
    assert.equal(hashKey("#nope"), null);
    assert.equal(hashKey(""), null);
    assert.equal(deepLinkTarget("#founding_agreement", centreRows(page())), null);
    assert.equal(deepLinkTarget("#coach_identity", centreRows(page())), null);
  });

  it("a deep link matches its key exactly: a longer, shorter or recased name opens nothing (M9)", () => {
    // `#termsX` must not match `#terms`, whichever way the key and the link differ.
    for (const near of [
      "#termsX",
      "#terms2",
      "#terms_",
      "#xterms",
      "#term",
      "#Terms",
      "#TERMS",
      "#terms/x",
      "#terms#x",
      "#safeguarding_leadX",
      "#safeguarding",
    ]) {
      assert.equal(hashKey(near), null, near);
      assert.equal(deepLinkTarget(near, centreRows(page())), null, near);
    }
    // The exact key, with or without its `#`, still opens its row.
    assert.equal(hashKey("#terms"), "terms");
    assert.equal(hashKey("terms"), "terms");
  });

  it("a malformed deep link names nothing and never throws", () => {
    for (const bad of ["#%", "#terms%", "#%E0%A4%A", "#%zz", "%"]) {
      assert.doesNotThrow(() => hashKey(bad));
      assert.equal(hashKey(bad), null);
      assert.doesNotThrow(() => deepLinkTarget(bad, centreRows(page())));
      assert.equal(deepLinkTarget(bad, centreRows(page())), null);
    }
    // A well-formed escape still decodes to its key.
    assert.equal(hashKey("#%74erms"), "terms");
  });
});

describe("layout: groups, the segment and one primary", () => {
  it("groups by the board's types", () => {
    assert.equal(groupOf("terms"), "acceptance");
    assert.equal(groupOf("safeguarding_lead"), "people");
    assert.equal(groupOf("signatory_authority"), "people");
    assert.equal(groupOf("trade_licence"), "verification");
    assert.equal(groupOf("payout_details"), "verification");
  });
  it("the one primary is the first action required to go live", () => {
    const p = page({
      agreements: [
        agreement("terms", { acceptance: accepted("terms") }),
        agreement("dpa"),
        agreement("privacy_notice"),
      ],
    });
    assert.equal(primaryKey(centreRows(p)), "dpa");
    assert.equal(primaryKey(centreRows(page({ canAccept: false }))), "trade_licence");
  });
  it("the segment filters; the summary counts and names what is left to go live", () => {
    const p = page({
      agreements: [
        agreement("terms", { acceptance: accepted("terms") }),
        agreement("dpa"),
        agreement("privacy_notice"),
      ],
    });
    p.items = p.items.map((i) => (i.key === "trade_licence" ? { ...i, status: "in_review" } : i));
    const rows = centreRows(p);
    assert.deepEqual(
      visibleRows(rows, "done").map((r) => r.key),
      ["terms"],
    );
    assert.deepEqual(
      visibleRows(rows, "waiting").map((r) => r.key),
      ["trade_licence"],
    );
    const s = summaryOf(rows);
    assert.equal(s.done, 1);
    assert.equal(s.total, 8);
    assert.equal(s.waiting, 1);
    assert.deepEqual(s.goLiveLeft, [
      "dpa",
      "privacy_notice",
      "trade_licence",
      "owner_identity",
      "safeguarding_lead",
    ]);
  });
  it("a document path becomes a link on the Academorix site; anything else is no link", () => {
    const site = (p: string) => `https://academorix.com${p}`;
    assert.equal(documentHref("/legal/terms", site), "https://academorix.com/legal/terms");
    assert.equal(documentHref("https://academorix.com/x", site), "https://academorix.com/x");
    assert.equal(documentHref("//evil.example/x", site), null);
    assert.equal(documentHref("javascript:alert(1)", site), null);
  });
});

describe("the academy-wide safeguarding lead (ACA-3101, CTO ruling 2 Dec)", () => {
  const leadItem = (
    status: GoLiveRequirementItem["status"],
    leadCount: number | null,
    academyWide: boolean,
  ): GoLiveRequirementItem => ({
    ...item("safeguarding_lead", status),
    detail: { kind: "safeguarding_lead", leadCount, academyWide },
  });
  const withLead = (i: GoLiveRequirementItem) => {
    const p = page();
    return { ...p, items: [...p.items.filter((x) => x.key !== "safeguarding_lead"), i] };
  };
  const leadRow = (i: GoLiveRequirementItem, l: LeadFacts | null = null) => {
    const r = centreRows(withLead(i), l).find((x) => x.key === "safeguarding_lead");
    if (!r) throw new Error("no safeguarding lead row");
    return r;
  };
  const can: LeadFacts = { canNominate: true, open: [], current: { lead: null, deputy: null } };

  it("branch leads only: a to-do, not required to go live, linking to the DSL rota", () => {
    const i = leadItem("done", 2, false);
    assert.equal(academyWideTodo(i), true);
    for (const l of [null, can]) {
      const r = leadRow(i, l);
      assert.equal(r.academyWideTodo, true);
      assert.equal(r.state, "todo");
      assert.equal(r.gates, false);
      assert.deepEqual(r.action, { kind: "link", to: DSL_ROTA_HREF });
    }
    assert.equal(DSL_ROTA_HREF, "/health/pickup");
    // Not a blocker: the summary's "to go live" list never names it.
    assert.ok(!summaryOf(centreRows(withLead(i))).goLiveLeft.includes("safeguarding_lead"));
  });

  it("branch leads only, a request to be the lead waiting: the request stays reachable", () => {
    const waiting: LeadFacts = {
      ...can,
      open: [
        { nomineeName: "Reem Haddad", expiresAt: "2026-12-07T10:00:00.000Z", position: "lead" },
      ],
    };
    const r = leadRow(leadItem("done", 1, false), waiting);
    assert.deepEqual(r.action, { kind: "name", pending: true, change: false });
    assert.equal(r.gates, false);
  });

  it("a root lead: fully done, no to-do", () => {
    const i = leadItem("done", 3, true);
    assert.equal(academyWideTodo(i), false);
    const r = leadRow(i, can);
    assert.equal(r.academyWideTodo, false);
    assert.equal(r.state, "done");
    assert.equal(r.gates, true);
    assert.deepEqual(r.action, { kind: "name", pending: false, change: true });
  });

  it("no lead: still a go-live blocker (never the to-do)", () => {
    const i = leadItem("todo", 0, false);
    assert.equal(academyWideTodo(i), false);
    const r = leadRow(i);
    assert.equal(r.academyWideTodo, false);
    assert.equal(r.gates, true);
    assert.ok(summaryOf(centreRows(withLead(i))).goLiveLeft.includes("safeguarding_lead"));
  });

  it("only the safeguarding lead row is ever the to-do", () => {
    for (const r of centreRows(withLead(leadItem("done", 1, false))))
      assert.equal(r.academyWideTodo, r.key === "safeguarding_lead");
  });
});
