import { randomBytes } from "node:crypto";

import { asRecord, type ApiResponse } from "../support/api-client";
import { record, type Severity } from "../support/findings";
import { expect, test } from "../support/fixtures";

/*
 * assistant: interest capture only (nothing answers a prompt). Any signed-in member may ask;
 * every read is the caller's own rows; a safeguarding / medical kind is refused; a prompt is
 * capped at 2000 characters and never reaches the audit log (services/academorix/insights/assistant/AGENTS.md).
 */
const SERVICE = "assistant";
const DENIED = [401, 403, 404];

// --- local helpers (shared helpers are owned by another agent) ----------------------------------
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(asRecord) : []);
const sentinel = (): string => `sentinel-assistant-${randomBytes(4).toString("hex")}-never-printed`;

function must(
  res: ApiResponse,
  persona: string,
  cond: boolean,
  summary: string,
  severity: Severity = "wrong-status",
  body?: unknown,
): void {
  if (!cond)
    record({
      severity: res.status >= 500 ? "5xx" : severity,
      check: "scenario",
      service: SERVICE,
      endpoint: `${res.method} ${res.path}`,
      method: res.method,
      path: res.path,
      persona,
      summary,
      request: { body },
      res,
    });
  expect(
    cond,
    `${summary} :: ${res.method} ${res.path} -> ${res.status} ${res.code ?? ""} ${res.message ?? ""}`,
  ).toBe(true);
}
const ok = (
  res: ApiResponse,
  persona: string,
  what: string,
  body?: unknown,
): Record<string, unknown> => {
  must(
    res,
    persona,
    res.status >= 200 && res.status < 300,
    `${what} should succeed`,
    "wrong-status",
    body,
  );
  return asRecord(res.json);
};
const invalid = (res: ApiResponse, persona: string, what: string, body?: unknown): void =>
  must(
    res,
    persona,
    res.status >= 400 && res.status < 500 && !!res.code,
    `${what}: expected a 4xx with an error code`,
    "wrong-status",
    body,
  );
const refused = (
  res: ApiResponse,
  persona: string,
  what: string,
  statuses: number[] = DENIED,
): void =>
  must(res, persona, statuses.includes(res.status), `${what}: expected ${statuses.join("/")}`);

const ask = (over: Record<string, unknown> = {}) => ({
  context: { route: "/athletes", kind: null, recordId: null },
  prompt: "e2e prompt",
  assistant: null,
  notify: false,
  ...over,
});

test.describe("assistant interest", () => {
  test("ask, idempotent retry, list newest first with limit, waitlist", async ({ as }) => {
    const coach = await as("coach");
    const prompt = sentinel();
    const key = `e2e-assistant-${Date.now()}`;
    const body = ask({
      prompt,
      assistant: "coach",
      context: { route: "/athletes?tab=x#top", kind: "athlete", recordId: "ath_example" },
      notify: true,
    });
    const r = await coach.post("/assistant/interest", body, { idempotencyKey: key });
    const saved = ok(r, "coach", "ask", body);
    must(
      r,
      "coach",
      typeof saved.id === "string" &&
        saved.id !== "" &&
        !Number.isNaN(Date.parse(String(saved.savedAt))),
      "answer has an id and a savedAt time",
    );
    must(r, "coach", saved.notifying === true, "notify:true joins the launch list");
    const again = ok(
      await coach.post("/assistant/interest", body, { idempotencyKey: key }),
      "coach",
      "retry with the same key",
    );
    must(r, "coach", again.id === saved.id, "same Idempotency-Key returns the same request");

    const list = await coach.get("/assistant/requests", { query: { limit: 50 } });
    const mine = arr(asRecord(list.json).requests).filter((x) => x.prompt === prompt);
    must(list, "coach", mine.length === 1, "the prompt is listed exactly once after a retry");
    must(
      list,
      "coach",
      mine[0]?.route === "/athletes" && mine[0]?.kind === "athlete",
      "the route is stored without query or fragment, with its kind",
    );
    const times = arr(asRecord(list.json).requests).map((x) => Date.parse(String(x.savedAt)));
    must(
      list,
      "coach",
      times.every((t, i) => i === 0 || t <= times[i - 1]!),
      "newest first",
    );

    for (const [limit, max] of [
      [1, 1],
      [0, 1],
      [-4, 1],
      [1000, 50],
    ] as const) {
      const l = await coach.get("/assistant/requests", { query: { limit } });
      must(
        l,
        "coach",
        l.status === 200 && arr(asRecord(l.json).requests).length <= max,
        `limit ${limit} returns at most ${max}`,
      );
    }
    invalid(
      await coach.get("/assistant/requests", { query: { limit: "many" } }),
      "coach",
      "a non-numeric limit",
    );

    must(
      await coach.get("/assistant/waitlist"),
      "coach",
      asRecord((await coach.get("/assistant/waitlist")).json).notifying === true,
      "the waitlist reports the coach as notifying",
    );
    // Asking again without notify never leaves the list.
    ok(
      await coach.post("/assistant/interest", ask({ notify: false })),
      "coach",
      "ask without notify",
    );
    must(
      await coach.get("/assistant/waitlist"),
      "coach",
      asRecord((await coach.get("/assistant/waitlist")).json).notifying === true,
      "notify:false does not remove the user from the list",
    );

    // A plain "notify me" (empty prompt) is not a saved prompt.
    const empty = ok(
      await coach.post("/assistant/interest", ask({ prompt: "", notify: true })),
      "coach",
      "notify-only",
    );
    const after = arr(
      asRecord((await coach.get("/assistant/requests", { query: { limit: 50 } })).json).requests,
    );
    must(
      list,
      "coach",
      !after.some((x) => x.id === empty.id),
      "a notify-only request is not in the saved prompts",
    );
  });

  test("validation: denied kinds, route, prompt size, assistant, ids", async ({ as }) => {
    const c = await as("frontDesk");
    for (const kind of [
      "medical",
      "Medical-Profile",
      "medical_card",
      "safeguarding",
      "safeguarding-case",
      "safeguarding_inbox",
      "concern",
      "injury",
      " MEDICAL ",
    ]) {
      const body = ask({ context: { route: "/x", kind, recordId: "rec_1" } });
      invalid(
        await c.post("/assistant/interest", body),
        "frontDesk",
        `denied kind "${kind}"`,
        body,
      );
    }
    for (const kind of ["athlete", "invoice", "team"])
      ok(
        await c.post(
          "/assistant/interest",
          ask({ context: { route: "/x", kind, recordId: null } }),
        ),
        "frontDesk",
        `kind ${kind} is allowed`,
      );
    const bad: [string, Record<string, unknown>][] = [
      ["route without a leading slash", { context: { route: "athletes" } }],
      ["empty route", { context: { route: "" } }],
      ["route that is only a query", { context: { route: "?a=b" } }],
      ["route over 300 chars", { context: { route: `/${"r".repeat(300)}` } }],
      ["prompt over 2000 chars", { prompt: "p".repeat(2001) }],
      ["unknown assistant", { assistant: "oracle" }],
      [
        "recordId over 64 chars",
        { context: { route: "/x", kind: "athlete", recordId: "r".repeat(65) } },
      ],
      ["context missing", { context: undefined }],
      ["context of the wrong type", { context: "/athletes" }],
      ["notify not a boolean", { notify: "yes" }],
      ["prompt not a string", { prompt: 42 }],
    ];
    for (const [name, patch] of bad) {
      const body = { ...ask(), ...patch };
      invalid(await c.post("/assistant/interest", body), "frontDesk", name, body);
    }
    ok(
      await c.post("/assistant/interest", ask({ prompt: "p".repeat(2000) })),
      "frontDesk",
      "a prompt of exactly 2000 chars",
    );
    for (const a of ["coach", "academy", "athlete", "parent"])
      ok(await c.post("/assistant/interest", ask({ assistant: a })), "frontDesk", `assistant ${a}`);
    invalid(
      await c.post("/assistant/interest", ask(), { idempotencyKey: false }),
      "frontDesk",
      "no Idempotency-Key",
    );
    invalid(
      await c.post("/assistant/interest", ask(), { idempotencyKey: "x" }),
      "frontDesk",
      "malformed Idempotency-Key",
    );
    invalid(
      await c.call("POST", "/assistant/interest", { rawBody: "{" }),
      "frontDesk",
      "malformed JSON",
    );
    // A record id with no kind is dropped, not stored.
    const stored = sentinel();
    ok(
      await c.post(
        "/assistant/interest",
        ask({ prompt: stored, context: { route: "/x", kind: null, recordId: "ath_orphan" } }),
      ),
      "frontDesk",
      "record id without a kind",
    );
    const row = arr(
      asRecord((await c.get("/assistant/requests", { query: { limit: 50 } })).json).requests,
    ).find((x) => x.prompt === stored);
    must(
      await c.get("/assistant/requests"),
      "frontDesk",
      !!row && row.kind === null,
      "a request without a kind has no kind",
    );
  });

  test("every member of the tenant may ask; strangers may not", async ({ as, anon }) => {
    for (const p of [
      "owner",
      "admin",
      "branchManager",
      "finance",
      "coach",
      "frontDesk",
      "medical",
      "guardian",
      "athlete",
    ] as const) {
      const c = await as(p);
      ok(await c.post("/assistant/interest", ask({ prompt: "" })), p, `${p} may ask`);
      ok(await c.get("/assistant/waitlist"), p, `${p} reads the waitlist flag`);
      ok(await c.get("/assistant/requests"), p, `${p} reads their prompts`);
    }
    refused(
      await anon.post("/assistant/interest", ask()),
      "anonymous",
      "ask without credentials",
      [401],
    );
    refused(await anon.get("/assistant/requests"), "anonymous", "list without credentials", [401]);
    refused(
      await anon.get("/assistant/waitlist"),
      "anonymous",
      "waitlist without credentials",
      [401],
    );
  });

  test("prompts are private to their author, their tenant, and out of the audit log", async ({
    as,
    tenantB,
  }) => {
    const guardian = await as("guardian");
    const owner = await as("owner");
    const secret = sentinel();
    ok(
      await guardian.post("/assistant/interest", ask({ prompt: `${secret} about my child` })),
      "guardian",
      "guardian asks",
    );
    const own = await guardian.get("/assistant/requests", { query: { limit: 50 } });
    must(own, "guardian", own.text.includes(secret), "the author reads their prompt");
    for (const [name, c] of [
      ["owner", owner],
      ["coach", await as("coach")],
      ["admin", await as("admin")],
      ["tenantB", tenantB],
    ] as const) {
      const other = await c.get("/assistant/requests", { query: { limit: 50 } });
      must(
        other,
        name,
        !other.text.includes(secret),
        `${name} never sees another user's prompt`,
        "isolation",
      );
    }
    // The same person asking from another academy has a separate history.
    const bSecret = sentinel();
    ok(await tenantB.post("/assistant/interest", ask({ prompt: bSecret })), "tenantB", "B asks");
    const aSees = await owner.get("/assistant/requests", { query: { limit: 50 } });
    must(
      aSees,
      "owner",
      !aSees.text.includes(bSecret),
      "an academy's prompts do not follow the user into another academy",
      "isolation",
    );
    // The prompt is not written to the audit log.
    const audit = await owner.get("/audit/log", { query: { limit: 100 } });
    must(
      audit,
      "owner",
      audit.status < 500 && !audit.text.includes(secret),
      "a prompt never reaches the audit log",
      "isolation",
    );
  });
});
