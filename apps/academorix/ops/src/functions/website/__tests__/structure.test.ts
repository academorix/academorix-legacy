import assert from "node:assert/strict";
import { test } from "node:test";

import type { WebsiteStructureGroup, WebsiteStructurePage } from "@academorix/api";

import {
  canPublishStructure,
  draftsValid,
  filterGroups,
  fromDraft,
  goesToValid,
  moveStep,
  moveToGroup,
  moveWithinGroup,
  parseWhere,
  problemsOfPage,
  reorderDrafts,
  topicProblems,
  topicsEdit,
  toDraft,
} from "../structure.function.ts";

const page = (href: string, over: Partial<WebsiteStructurePage> = {}): WebsiteStructurePage => ({
  href,
  name: href.slice(1) || "home",
  hasBar: true,
  topics: [],
  previous: null,
  next: null,
  headerCta: null,
  links: 0,
  brokenLinks: 0,
  ...over,
});

const group = (key: string, hrefs: string[]): WebsiteStructureGroup => ({
  key,
  label: key,
  kind: "menu",
  pages: hrefs.map((h) => page(h)),
});

test("a drag becomes a move after the page that now sits above it", () => {
  assert.deepEqual(moveWithinGroup("product", ["/b", "/a", "/c"], "/a"), {
    op: "move",
    href: "/a",
    menu: "product",
    after: "/b",
  });
  assert.equal(moveWithinGroup("product", ["/a"], "/zzz"), null);
  assert.equal(moveWithinGroup("product", ["/a", "/b"], "/a")?.after, null);
});

test("a step moves one place and stops at the ends", () => {
  const g = group("product", ["/a", "/b", "/c"]);
  assert.equal(moveStep(g, "/a", -1), null);
  assert.equal(moveStep(g, "/c", 1), null);
  assert.equal(moveStep(g, "/c", -1)?.after, "/a");
});

test("moving to another group puts the page last", () => {
  const g = group("sports", ["/s1", "/s2"]);
  assert.deepEqual(moveToGroup(g, "/x"), { op: "move", href: "/x", menu: "sports", after: "/s2" });
  assert.equal(moveToGroup(group("empty", []), "/x").after, null);
});

test("search drops groups with no match", () => {
  const groups = [group("product", ["/product"]), group("sports", ["/football"])];
  assert.deepEqual(
    filterGroups(groups, "foot").map((g) => g.key),
    ["sports"],
  );
  assert.equal(filterGroups(groups, "").length, 2);
});

test("a topic's target is an anchor or a site path, and edits round-trip", () => {
  const anchor = toDraft({ label: "Schedule", id: "schedule", href: null, coming: false });
  assert.equal(anchor.target, "#schedule");
  assert.deepEqual(fromDraft(anchor), {
    label: "Schedule",
    id: "schedule",
    href: null,
    coming: false,
  });
  const path = { ...anchor, target: "/product" };
  assert.deepEqual(fromDraft(path), {
    label: "Schedule",
    id: null,
    href: "/product",
    coming: false,
  });
  assert.deepEqual(topicProblems({ ...anchor, label: " " }), ["label"]);
  assert.deepEqual(topicProblems({ ...anchor, target: "nope" }), ["target"]);
  assert.equal(draftsValid([anchor, path]), true);
});

test("an unchanged topic list is no edit", () => {
  const p = page("/product", { topics: [{ label: "A", id: "a", href: null, coming: false }] });
  assert.equal(topicsEdit(p, p.topics.map(toDraft)), null);
  const [d] = p.topics.map(toDraft);
  assert.ok(d);
  assert.equal(topicsEdit(p, [{ ...d, label: "B" }])?.op, "set_topics");
});

test("topics reorder by key and stop at the ends", () => {
  const a = toDraft({ label: "A", id: "a", href: null, coming: false });
  const b = toDraft({ label: "B", id: "b", href: null, coming: false });
  assert.deepEqual(
    reorderDrafts([a, b], b.key, -1).map((d) => d.label),
    ["B", "A"],
  );
  assert.deepEqual(
    reorderDrafts([a, b], a.key, -1).map((d) => d.label),
    ["A", "B"],
  );
});

test("the header button target is a site path or an https address", () => {
  assert.equal(goesToValid(""), true);
  assert.equal(goesToValid("/pricing#founding"), true);
  assert.equal(goesToValid("https://example.com"), true);
  assert.equal(goesToValid("http://example.com"), false);
});

test("where a link problem sits", () => {
  assert.deepEqual(parseWhere("menu:sports"), { kind: "menu", ref: "sports" });
  assert.deepEqual(parseWhere("bar:/product/schedule"), { kind: "bar", ref: "/product/schedule" });
  assert.deepEqual(parseWhere("footer"), { kind: "footer", ref: null });
  const problems = [
    { code: "broken_link" as const, where: "bar:/a", label: null, href: "/x", blocking: true },
    {
      code: "broken_link" as const,
      where: "menu:sports",
      label: "Rugby",
      href: "/y",
      blocking: true,
    },
  ];
  assert.equal(problemsOfPage(problems, "/a").length, 1);
});

test("publish needs a draft, no blocking problem and the capability", () => {
  const s = {
    hasDraft: true,
    check: { problems: [] as never[] },
  } as unknown as Parameters<typeof canPublishStructure>[0];
  assert.equal(canPublishStructure(s, true), true);
  assert.equal(canPublishStructure(s, false), false);
  assert.equal(canPublishStructure({ ...s, hasDraft: false }, true), false);
});
