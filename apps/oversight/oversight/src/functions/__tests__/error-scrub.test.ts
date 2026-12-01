import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  faultTags,
  normalizeRoute,
  REDACTED,
  ROUTE_WORDS,
  scrubBreadcrumb,
  scrubEvent,
  scrubMessage,
  scrubUrl,
  shouldReport,
} from "../error-scrub.ts";

const SRC = fileURLToPath(new URL("..", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** An `ApiError` as `@academorix/oversight-api` builds one, without importing it. */
function apiError(code: string, extra: Record<string, unknown> = {}): Error {
  return Object.assign(new Error("Amal Haddad already holds this case"), {
    name: "ApiError",
    code,
    ...extra,
  });
}

describe("addresses in a report", () => {
  it("keep route words only: every other segment is :id, and no query or fragment", () => {
    assert.equal(normalizeRoute("/cases/case_7f3/appeal?from=mail#top"), "/cases/:id/appeal");
    assert.equal(normalizeRoute("/register/al-noor-sports-academy"), "/register/:id");
    assert.equal(normalizeRoute("/invitation/eyJhbGciOi.secret"), "/invitation/:id");
    assert.equal(normalizeRoute("/academies/aca_12/overview"), "/academies/:id/overview");
    assert.equal(
      normalizeRoute("/inspector/visits/ins_4/signoff"),
      "/inspector/visits/:id/signoff",
    );
    assert.equal(normalizeRoute(""), "/");
    assert.equal(normalizeRoute("/?token=abc"), "/");
  });

  it("keep the origin of an absolute address and refuse any other scheme", () => {
    assert.equal(
      scrubUrl("https://officials.nysa.example/requests/req_9/view?share=tok#x"),
      "https://officials.nysa.example/requests/:id/view",
    );
    assert.equal(scrubUrl("blob:https://officials.nysa.example/1234"), REDACTED);
    assert.equal(scrubUrl("/confirm-visit#token=abc"), "/confirm-visit");
  });

  it("know every fixed word of the route tables (a new route word is added to ROUTE_WORDS)", () => {
    const missing = new Set<string>();
    for (const file of sourceFiles(SRC)) {
      for (const match of readFileSync(file, "utf8").matchAll(/\bpath: "([^"(]*)"/g)) {
        for (const raw of (match[1] ?? "").split("/")) {
          const word = raw.replace(/\?$/, "");
          if (word === "" || word === "*" || word.startsWith(":")) continue;
          if (!ROUTE_WORDS.has(word)) missing.add(word);
        }
      }
    }
    assert.deepEqual([...missing], []);
  });
});

describe("messages in a report", () => {
  it("lose emails, ids, dates, long numbers, tokens and addresses", () => {
    const out = scrubMessage(
      "Load of https://officials.nysa.example/cases/case_7f3?x=1 for amal@example.test failed on 2026-11-28 " +
        "(ref INS-2026-0042, phone +971 50 123 4567, token eyJhbGciOiJIUzI1NiJ9abcdefghijklmnopqrstuvwxyz0123, " +
        "id 0b6f6c1e-8a9d-4c1e-9f3a-2d5b7e8c9a10)",
    );
    for (const leaked of [
      "case_7f3",
      "x=1",
      "amal@",
      "2026-11-28",
      "INS-2026-0042",
      "123 4567",
      "eyJhbGci",
      "0b6f6c1e",
    ])
      assert.ok(!out.includes(leaked), `${leaked} leaked: ${out}`);
    assert.ok(out.includes("https://officials.nysa.example/cases/:id"));
  });

  it("keep a plain fault readable and cap a long one", () => {
    assert.equal(
      scrubMessage("Cannot read properties of undefined (reading 'score')"),
      "Cannot read properties of undefined (reading 'score')",
    );
    assert.equal(scrubMessage("a ".repeat(400)).length, 300);
  });
});

describe("an event before it is sent", () => {
  it("drops the person and the request, reduces addresses, withholds an ApiError's words and keeps allowed tags", () => {
    const event = scrubEvent({
      user: { id: "usr_1", email: "amal@example.test", ip_address: "{{auto}}" },
      server_name: "laptop-amal",
      extra: { record: "Case of Amal" },
      message: "Failed for amal@example.test",
      transaction: "/cases/case_7f3",
      tags: {
        area: "route",
        code: "unavailable",
        request_id: "req_01JD8",
        official: "Amal Haddad",
        reason: "a sentence with spaces",
      },
      request: {
        url: "https://officials.nysa.example/cases/case_7f3?tab=notes",
        cookies: { __Host_amx_session: "s" },
        headers: { Referer: "https://officials.nysa.example/cases/case_7f3", "User-Agent": "x" },
        data: { note: "text" },
        query_string: "tab=notes",
        env: { REMOTE_ADDR: "10.0.0.1" },
      },
      exception: {
        values: [
          { type: "ApiError", value: "Amal Haddad already holds this case" },
          { type: "TypeError", value: "bad id case_7f3" },
        ],
      },
      breadcrumbs: [
        {
          category: "navigation",
          message: "to case",
          data: { from: "/cases", to: "/cases/case_7f3?x=1" },
        },
        { category: "console", message: "Amal" },
        { category: "fetch", data: { url: "/api/cases/case_7f3" } },
      ],
    });
    assert.equal(event.user, undefined);
    assert.equal(event.server_name, undefined);
    assert.equal(event.extra, undefined);
    assert.deepEqual(event.request, { url: "https://officials.nysa.example/cases/:id" });
    assert.equal(event.message, `Failed for ${REDACTED}`);
    assert.equal(event.transaction, "/cases/:id");
    assert.deepEqual(event.tags, { area: "route", code: "unavailable", request_id: "req_01JD8" });
    assert.deepEqual(event.exception?.values, [
      { type: "ApiError", value: REDACTED },
      { type: "TypeError", value: `bad id ${REDACTED}` },
    ]);
    assert.deepEqual(event.breadcrumbs, [
      { category: "navigation", message: undefined, data: { from: "/cases", to: "/cases/:id" } },
    ]);
    assert.ok(!JSON.stringify(event).includes("Amal"));
  });

  it("keeps navigation as the only breadcrumb", () => {
    assert.equal(scrubBreadcrumb({ category: "ui.click", message: "button.save" }), null);
    assert.equal(scrubBreadcrumb({ category: "xhr", data: { url: "/api/x?y=1" } }), null);
    assert.deepEqual(scrubBreadcrumb({ category: "navigation", data: { to: "/wall" } }), {
      category: "navigation",
      message: undefined,
      data: { to: "/wall" },
    });
  });
});

describe("which faults are reported, with which tags", () => {
  it("reports faults, never an answer the official can act on", () => {
    assert.equal(shouldReport(new TypeError("x")), true);
    assert.equal(shouldReport("a string rejection"), true);
    assert.equal(shouldReport(apiError("unavailable")), true);
    for (const code of [
      "not_found",
      "permission_denied",
      "invalid_argument",
      "unauthenticated",
      "aborted",
    ])
      assert.equal(shouldReport(apiError(code)), false, code);
    assert.equal(shouldReport(apiError("unavailable", { why: "no-endpoint" })), false);
    assert.equal(shouldReport(apiError("unavailable", { retryAfterSeconds: 30 })), false);
    assert.equal(shouldReport(Object.assign(new Error("x"), { name: "AbortError" })), false);
  });

  it("tags the area, a stale chunk and an ApiError's codes and request id, value-free only", () => {
    assert.deepEqual(faultTags(new Error("x"), { area: "section" }), { area: "section" });
    assert.deepEqual(faultTags(new Error("x"), { area: "route", staleChunk: true }), {
      area: "route",
      stale_chunk: "yes",
    });
    assert.deepEqual(
      faultTags(apiError("unavailable", { errorCode: "upstream_down", requestId: "req_01JD8" }), {
        area: "app",
      }),
      { area: "app", code: "unavailable", reason: "upstream_down", request_id: "req_01JD8" },
    );
    assert.deepEqual(faultTags(apiError("unavailable", { requestId: "a b c" }), { area: "app" }), {
      area: "app",
      code: "unavailable",
    });
  });
});
