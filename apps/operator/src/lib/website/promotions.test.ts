import assert from "node:assert/strict";
import { test } from "node:test";

import type { WebsitePromotion } from "@academorix/api";

import {
  addPath,
  barLayout,
  blockingMissing,
  canSubmit,
  clashDisplays,
  draftToInput,
  editorMode,
  emptyDraft,
  fillPreview,
  historyFields,
  historyKind,
  normalizePath,
  priorityPreset,
  promotionKeyFromName,
  saveIssues,
  submitChecklist,
  timelineTicks,
  timelineWindow,
  unfilled,
  validateDraft,
  type PromotionDraft,
} from "./promotions.ts";

const DAY = 86_400_000;
// 15 Nov 2026, 10:00 in Dubai (UTC+4): the window starts at Dubai midnight of that day.
const NOW = Date.UTC(2026, 10, 15, 6, 0);
const START = Date.UTC(2026, 10, 14, 20, 0);
const iso = (ms: number) => new Date(ms).toISOString();

const promo = (over: Partial<WebsitePromotion> = {}): WebsitePromotion => ({
  id: "p1",
  key: "founding",
  revision: 1,
  revisionOf: null,
  name: "Founding",
  kind: "announcement_bar",
  copy: {},
  linkHref: "/founding",
  targets: { mode: "all", groups: [], paths: [], excludePaths: [] },
  startsAt: iso(START),
  endsAt: iso(START + 30 * DAY),
  priority: 100,
  liveSource: "none",
  offerKey: "founding_2026",
  state: "approved",
  shownState: "live",
  missingLocales: [],
  rejectionReason: null,
  supersededAt: null,
  createdBy: "usr_a",
  createdAt: iso(START),
  updatedAt: iso(START),
  submittedBy: null,
  submittedAt: null,
  approvedBy: null,
  approvedAt: null,
  pausedAt: null,
  endedAt: null,
  endedBy: null,
  clash: null,
  canApprove: false,
  ...over,
});

const fullCopy = (tag: string) => ({
  tag,
  text: "Pro at {price} a month.",
  linkLabel: "See it",
  dismissLabel: "Close",
  ariaLabel: "Offer",
});

const fullDraft = (): PromotionDraft => ({
  ...emptyDraft(),
  name: "Founding",
  linkHref: "/founding",
  startsAt: "2026-12-01T00:00",
  copy: { en: fullCopy("New"), ar: fullCopy("جديد"), ru: fullCopy("Новое") },
});

test("a page path is normalised the way the server matches it", () => {
  assert.equal(normalizePath("/EN/Pricing/?x=1"), "/pricing");
  assert.equal(normalizePath("/ar"), "/");
  assert.equal(normalizePath("pricing"), null);
  assert.equal(normalizePath("/a b"), null);
});

test("the timeline window starts at Dubai midnight and spans eight weeks", () => {
  const w = timelineWindow(NOW);
  assert.equal(w.startMs, START);
  assert.equal(w.endMs - w.startMs, 56 * DAY);
  const ticks = timelineTicks(w);
  assert.equal(ticks.length, 8);
  assert.equal(ticks[0]!.leftPct, 0);
  assert.equal(ticks[1]!.leftPct, 12.5);
});

test("a bar is placed in the window, cut at the edges, or left out", () => {
  const w = timelineWindow(NOW);
  const a = barLayout(START + 7 * DAY, START + 14 * DAY, w)!;
  assert.equal(a.leftPct, 12.5);
  assert.equal(a.widthPct, 12.5);
  assert.equal(a.clippedStart, false);
  const b = barLayout(START - 10 * DAY, null, w)!;
  assert.equal(b.leftPct, 0);
  assert.equal(b.clippedStart, true);
  assert.equal(b.clippedEnd, true);
  assert.equal(b.openEnded, true);
  assert.equal(barLayout(START - 10 * DAY, START - DAY, w), null);
  assert.equal(barLayout(null, null, w), null);
});

test("two announcement bars that meet on one page clash, the higher priority number first", () => {
  const a = promo({
    id: "a",
    key: "a",
    priority: 100,
    startsAt: iso(START),
    endsAt: iso(START + 10 * DAY),
  });
  const b = promo({
    id: "b",
    key: "b",
    priority: 50,
    startsAt: iso(START + 5 * DAY),
    endsAt: iso(START + 20 * DAY),
  });
  const [c] = clashDisplays([a, b]);
  assert.equal(c!.winner.id, "a");
  assert.equal(c!.loser.id, "b");
  assert.equal(c!.fromMs, START + 5 * DAY);
  assert.equal(c!.toMs, START + 10 * DAY);
  assert.deepEqual(c!.pages, []);
});

test("callouts, other pages, separate times and revisions of one promotion do not clash", () => {
  const a = promo({
    id: "a",
    key: "a",
    targets: { mode: "paths", groups: [], paths: ["/pricing"], excludePaths: [] },
  });
  const callout = promo({ id: "c", key: "c", kind: "pricing_callout" });
  const other = promo({
    id: "o",
    key: "o",
    targets: { mode: "paths", groups: [], paths: ["/demo"], excludePaths: [] },
  });
  const later = promo({
    id: "l",
    key: "l",
    startsAt: iso(START + 60 * DAY),
    endsAt: null,
    targets: a.targets,
  });
  const rev = promo({ id: "r", key: "a", targets: a.targets });
  assert.deepEqual(clashDisplays([a, callout, other, later, rev]), []);
});

test("the placeholder preview fills real values and leaves out a sentence without one", () => {
  const text = "{placesLeft} places left. Pro at {price} a month.";
  assert.equal(
    fillPreview(text, { placesLeft: "3", price: "AED 249.00" }),
    "3 places left. Pro at AED 249.00 a month.",
  );
  assert.equal(fillPreview(text, { price: "AED 249.00" }), "Pro at AED 249.00 a month.");
  assert.equal(fillPreview("{placesLeft} left.", {}), null);
  assert.deepEqual(unfilled(text, { price: "x" }), ["placesLeft"]);
});

test("an empty draft cannot be submitted and names the languages without words", () => {
  const v = validateDraft(emptyDraft());
  assert.ok(v.submit.some((i) => i.code === "required" && i.locale === "en" && i.field === "tag"));
  assert.deepEqual(v.missing, ["en", "ar", "ru"]);
  assert.equal(canSubmit(v, []), false);
});

test("a language with no words blocks the submit unless the English fallback is accepted", () => {
  const d = fullDraft();
  d.copy.ru = emptyDraft().copy.ru;
  const v = validateDraft(d);
  assert.deepEqual(v.submit, []);
  assert.deepEqual(blockingMissing(v, []), ["ru"]);
  assert.equal(canSubmit(v, []), false);
  assert.equal(canSubmit(v, ["ru"]), true);
});

test("a started language must be whole", () => {
  const d = fullDraft();
  d.copy.ar = { ...emptyDraft().copy.ar, tag: "جديد" };
  const v = validateDraft(d);
  assert.deepEqual(v.partial, ["ar"]);
  assert.ok(v.submit.some((i) => i.locale === "ar" && i.field === "text"));
  assert.equal(canSubmit(v, ["ar"]), false);
});

test("a complete draft in three languages can be submitted", () => {
  const v = validateDraft(fullDraft());
  assert.deepEqual(v.save, []);
  assert.deepEqual(v.submit, []);
  assert.equal(canSubmit(v, []), true);
});

test("saving is refused for a long tag, an unknown placeholder, places left without a source, a bad end", () => {
  const d = fullDraft();
  d.copy.en = {
    ...d.copy.en,
    tag: "x".repeat(25),
    text: "{nope} and {placesLeft}",
  };
  d.endsAt = "2026-11-30T00:00";
  const codes = saveIssues(d).map((i) => i.code);
  assert.ok(codes.includes("tooLong"));
  assert.ok(codes.includes("unknownPlaceholder"));
  assert.ok(codes.includes("placesLeftNeedsSource"));
  assert.ok(codes.includes("endBeforeStart"));
  d.liveSource = "founding_places_left";
  assert.ok(!saveIssues(d).some((i) => i.code === "placesLeftNeedsSource"));
});

test("the wire input leaves out empty languages and reads dates as Dubai time", () => {
  const d = fullDraft();
  d.copy.ru = emptyDraft().copy.ru;
  const input = draftToInput(d);
  assert.deepEqual(Object.keys(input.copy ?? {}), ["en", "ar"]);
  assert.equal(input.startsAt, "2026-11-30T20:00:00.000Z");
  assert.equal(input.endsAt, null);
});

test("targets take a path once, normalised, and refuse the root as a group", () => {
  assert.deepEqual(addPath([], "/Pricing/").list, ["/pricing"]);
  assert.equal(addPath(["/pricing"], "/pricing").problem, "duplicate");
  assert.equal(addPath([], "nope").problem, "badPath");
  assert.equal(addPath([], "/", { group: true }).problem, "rootGroup");
});

test("priority presets and the key made from a name", () => {
  assert.equal(priorityPreset(300), "first");
  assert.equal(priorityPreset(100), "normal");
  assert.equal(priorityPreset(7), "custom");
  assert.equal(promotionKeyFromName("Open week for swim schools"), "open_week_for_swim_schools");
  assert.equal(promotionKeyFromName("Open week", ["open_week"]), "open_week_2");
  assert.match(promotionKeyFromName("عرض"), /^promotion_/);
});

test("the editor mode follows the stored state and the server's canEdit", () => {
  assert.equal(editorMode(null, true), "new");
  assert.equal(editorMode(null, false), "readOnly");
  assert.equal(editorMode(promo({ state: "draft", shownState: "draft" }), true), "draft");
  assert.equal(editorMode(promo({ state: "rejected", shownState: "rejected" }), true), "draft");
  assert.equal(editorMode(promo({ state: "submitted", shownState: "submitted" }), true), "waiting");
  assert.equal(editorMode(promo(), true), "revision");
  assert.equal(editorMode(promo(), false), "readOnly");
});

test("history words come from the server's action names; unknown fields are dropped", () => {
  assert.equal(historyKind("revision_edited"), "edited");
  assert.equal(historyKind("approve"), "approved");
  assert.equal(historyKind("whatever"), "other");
  assert.deepEqual(historyFields(["copy", "priority", "secret", "copy"]), [
    "fieldCopy",
    "fieldPriority",
  ]);
});

test("the submit summary says which languages changed against the live version", () => {
  const live = promo({
    copy: { en: fullCopy("New"), ar: fullCopy("جديد"), ru: fullCopy("Новое") },
  });
  const d = fullDraft();
  d.startsAt = "2026-11-15T00:00";
  d.endsAt = "2026-12-15T00:00";
  d.priority = 100;
  d.copy.en = { ...d.copy.en, text: "Pro at {price} a month for {months} months." };
  const s = submitChecklist(live, d);
  assert.equal(s.isNew, false);
  assert.deepEqual(s.wordsChanged, ["en"]);
  assert.deepEqual(s.languagesComplete, ["en", "ar", "ru"]);
  assert.equal(submitChecklist(null, d).isNew, true);
});
