import assert from "node:assert/strict";
import { test } from "node:test";

import type { OperatorCopyChannel, OperatorCopyVersion } from "@academorix/api";

import {
  BODY_MAX,
  SUBJECT_MAX,
  channelActions,
  draftProblem,
  groupTemplates,
  newestFirst,
  servingOf,
  startingText,
  unknownVariables,
  versionTone,
  type CopyTemplate,
} from "../notification-copy.constant.ts";

const template = (key: string, category: string, name: string, description = ""): CopyTemplate => ({
  key,
  category,
  name,
  description,
  channels: ["push", "sms"],
  served: 0,
  drafts: 0,
});

const version = (n: number, status: OperatorCopyVersion["status"]): OperatorCopyVersion => ({
  version: n,
  status,
  subject: null,
  body: `body ${n}`,
  changeNote: "A note long enough",
  editedBy: "usr_1",
  editedByName: "Sam",
  editedAt: "2026-11-20T10:00:00Z",
  publishedBy: null,
  publishedByName: "",
  publishedAt: null,
  preview: { subject: null, body: `body ${n}` },
});

const channel = (over: Partial<OperatorCopyChannel> = {}): OperatorCopyChannel => ({
  channel: "push",
  hasSubject: true,
  editable: true,
  fixedReason: null,
  draft: null,
  published: null,
  history: [],
  ...over,
});

test("templates are grouped by category and sorted", () => {
  const groups = groupTemplates(
    [
      template("b.two", "schedule", "Zeta"),
      template("a.one", "payments", "Invoice"),
      template("b.one", "schedule", "Alpha"),
    ],
    "",
  );
  assert.deepEqual(
    groups.map((g) => g.category),
    ["payments", "schedule"],
  );
  assert.deepEqual(
    groups[1]!.templates.map((t) => t.name),
    ["Alpha", "Zeta"],
  );
});

test("the search matches name, key, category and description", () => {
  const all = [
    template("session.cancelled", "schedule", "Session cancelled", "A coach cancels"),
    template("invoice.due", "payments", "Invoice due"),
  ];
  const keys = (q: string) => groupTemplates(all, q).flatMap((g) => g.templates.map((t) => t.key));
  assert.deepEqual(keys("INVOICE"), ["invoice.due"]);
  assert.deepEqual(keys("session."), ["session.cancelled"]);
  assert.deepEqual(keys("payments"), ["invoice.due"]);
  assert.deepEqual(keys("coach"), ["session.cancelled"]);
  assert.deepEqual(keys("nothing here"), []);
  assert.equal(keys("  ").length, 2);
});

test("unknown variables are found once each, with spaces allowed", () => {
  const allowed = [{ name: "academy" }, { name: "child" }];
  assert.deepEqual(unknownVariables(allowed, "Hi {{ child }} at {{academy}}"), []);
  assert.deepEqual(unknownVariables(allowed, "{{zeta}} {{alpha}}", "{{zeta}}", null), [
    "alpha",
    "zeta",
  ]);
});

test("a draft needs a body inside the limits and only known variables", () => {
  const variables = [{ name: "academy" }];
  const ok = { subject: "", body: "Hello {{academy}}", hasSubject: false, variables };
  assert.equal(draftProblem(ok), null);
  assert.deepEqual(draftProblem({ ...ok, body: "   " }), { kind: "empty" });
  assert.deepEqual(draftProblem({ ...ok, body: "x".repeat(BODY_MAX + 1) }), { kind: "bodyLong" });
  assert.equal(draftProblem({ ...ok, body: "x".repeat(BODY_MAX) }), null);
  assert.deepEqual(
    draftProblem({ ...ok, hasSubject: true, subject: "s".repeat(SUBJECT_MAX + 1) }),
    {
      kind: "subjectLong",
    },
  );
  // A subject on a channel with no subject is ignored, as the server does.
  assert.equal(draftProblem({ ...ok, subject: "s".repeat(SUBJECT_MAX + 1) }), null);
  assert.deepEqual(draftProblem({ ...ok, body: "{{who}}" }), { kind: "unknown", names: ["who"] });
});

test("what a channel serves", () => {
  assert.equal(servingOf(channel()), "code");
  assert.equal(servingOf(channel({ published: version(1, "published") })), "published");
  assert.equal(
    servingOf(channel({ editable: false, fixedReason: "email_fixed", published: null })),
    "fixed",
  );
});

test("buttons follow the roster role, the channel and what exists", () => {
  const plain = channel();
  assert.deepEqual(channelActions(plain, true), {
    edit: true,
    publish: false,
    discard: false,
    withdraw: false,
  });
  const full = channel({ draft: version(2, "draft"), published: version(1, "published") });
  assert.deepEqual(channelActions(full, true), {
    edit: true,
    publish: true,
    discard: true,
    withdraw: true,
  });
  assert.deepEqual(channelActions(full, false), {
    edit: false,
    publish: false,
    discard: false,
    withdraw: false,
  });
  assert.equal(
    channelActions(channel({ editable: false, fixedReason: "text_fixed" }), true).edit,
    false,
  );
});

test("a draft starts from the draft, else what is served, else empty", () => {
  assert.deepEqual(startingText(channel()), { subject: "", body: "" });
  const published = { ...version(1, "published"), subject: "S1" };
  assert.deepEqual(startingText(channel({ published })), { subject: "S1", body: "body 1" });
  assert.deepEqual(startingText(channel({ published, draft: version(2, "draft") })), {
    subject: "",
    body: "body 2",
  });
});

test("history reads newest first and tones follow the status", () => {
  const history = [version(1, "published"), version(3, "draft"), version(2, "withdrawn")];
  assert.deepEqual(
    newestFirst(history).map((v) => v.version),
    [3, 2, 1],
  );
  assert.equal(history[0]!.version, 1, "the input is not reordered");
  assert.equal(versionTone(version(1, "published")), "success");
  assert.equal(versionTone(version(1, "withdrawn")), "warning");
  assert.equal(versionTone(version(1, "draft")), "default");
});
