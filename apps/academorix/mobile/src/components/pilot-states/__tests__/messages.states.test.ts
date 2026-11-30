import { describe, expect, it } from "vitest";

import {
  controlsWithoutTestId,
  emptiesWithoutDescription,
  hasOfflineGuard,
  physicalClasses,
  rawColours,
  readSource,
  smallButtonsUnder44,
  tagProps,
  untitledLoads,
  usesSharedLoadStates,
} from "../contract";

/** Messages flow (inbox, thread, new message, report, attachments, voice): the phone's pilot flow. */
const INBOX = "src/app/messages/index.tsx";
const THREAD = "src/app/messages/[id].tsx";
const NEW = "src/app/messages/new.tsx";
const BUBBLE = "src/components/messages/bubble.tsx";
const REPORT = "src/components/messages/report-panel.tsx";
const ROW = "src/components/messages/thread-row.tsx";
const ATTACHMENTS = "src/components/messages/attachments.tsx";
const VOICE = "src/components/messages/voice.tsx";

const FILES = [INBOX, THREAD, NEW, BUBBLE, REPORT, ROW, ATTACHMENTS, VOICE];
const LOADS = [INBOX, THREAD];
// Writes that are not queued offline: new thread, report, and the thread's files and private replies.
const NOT_QUEUED_WRITES = [THREAD, NEW, REPORT];
// Files that print member-written text.
const MEMBER_TEXT = [BUBBLE, ROW];

/**
 * Rules that do not hold for a file today: `[file, rule, one-line reason]`. A file listed here skips
 * that rule's assertion (the rule is never weakened for the others) and is reported. Empty when
 * every file passes every rule.
 */
const KNOWN_GAPS: [file: string, rule: string, reason: string][] = [];
const gap = (file: string, rule: string) => KNOWN_GAPS.some(([f, r]) => f === file && r === rule);
const forRule = (rule: string, files: string[]) => files.filter((f) => !gap(f, rule));

describe("messages: loading and error", () => {
  for (const f of forRule("loads", LOADS))
    it(`${f} loads through the shared states, each with a title`, () => {
      const src = readSource(f);
      expect(usesSharedLoadStates(src)).toBe(true);
      expect(untitledLoads(src)).toEqual([]);
    });

  it("the inbox search shows a loading line and a failure row with a retry", () => {
    const src = readSource(INBOX);
    expect(src).toContain('testID="messages.search.loading"');
    expect(src).toContain('testID="messages.search.error"');
    expect(src).toContain('testID="messages.search.retry"');
    expect(src).toMatch(/onPress=\{\(\) => void search\.refetch\(\)\}/);
  });

  it("the inbox shows 'No matches' only after the search has loaded and not failed", () => {
    const src = readSource(INBOX);
    const empty = src.slice(src.indexOf("empty={"), src.indexOf("footer={"));
    // The empty slot hides while a search is pending or failed; the no-matches Empty comes after.
    const guard = empty.search(/searchPending\s*\|\|\s*searchFailed/);
    const noMatches = empty.indexOf("mobile.messages.noMatches");
    expect(guard).toBeGreaterThan(-1);
    expect(noMatches).toBeGreaterThan(guard);
  });
});

describe("messages: empty states say what to do", () => {
  for (const f of forRule("empty", FILES))
    it(`${f} has no Empty without a description`, () => {
      expect(emptiesWithoutDescription(readSource(f))).toEqual([]);
    });

  it("the thread has an empty line for a conversation with no messages", () => {
    const src = readSource(THREAD);
    expect(src).toContain('testID="messagesThread.empty"');
    expect(src).toContain("mobile.messages.state.emptyThread");
  });

  it("the inbox has an Empty with a description for no matches and for no threads", () => {
    expect(tagProps(readSource(INBOX), "Empty").length).toBeGreaterThanOrEqual(2);
  });
});

describe("messages: offline", () => {
  it("a text message in the thread is still queued offline", () => {
    const src = readSource(THREAD);
    expect(src).toMatch(/\buseQueue\b/);
    expect(src).toMatch(/\buseQueuedMessages\b/);
    expect(src).toMatch(/queue\.enqueue\(\{\s*kind:\s*"message\.send"/);
    expect(src).toMatch(/queue\.flush\(\)/);
  });

  it("the thread blocks only a private reply or a message with files while offline", () => {
    expect(readSource(THREAD)).toMatch(
      /needsConnection\s*=\s*!online\s*&&\s*\(privateReply\s*\|\|\s*files\.length\s*>\s*0\)/,
    );
  });

  for (const f of forRule("offline", NOT_QUEUED_WRITES))
    it(`${f} guards its non-queued actions with the shared line`, () => {
      expect(hasOfflineGuard(readSource(f))).toBe(true);
    });
});

describe("messages: 44 pt targets", () => {
  for (const f of forRule("44pt", FILES))
    it(`${f} has no small Button under 44 pt`, () => {
      expect(smallButtonsUnder44(readSource(f))).toEqual([]);
    });
});

describe("messages: Arabic RTL", () => {
  for (const f of forRule("rtl", FILES))
    it(`${f} uses logical layout classes only`, () => {
      expect(physicalClasses(readSource(f))).toEqual([]);
    });

  for (const f of forRule("memberText", MEMBER_TEXT))
    it(`${f} isolates member-written text and leaves accessibility labels unwrapped`, () => {
      const src = readSource(f);
      expect(src).toMatch(/\bmemberText\(/);
      const wrapped = src
        .split("\n")
        .map((l, i) => ({ l, n: i + 1 }))
        .filter(({ l }) => l.includes("accessibilityLabel") && l.includes("memberText("))
        .map(({ n }) => n);
      expect(wrapped).toEqual([]);
    });
});

describe("messages: light and dark", () => {
  for (const f of forRule("colours", FILES))
    it(`${f} uses colour tokens only`, () => {
      expect(rawColours(readSource(f))).toEqual([]);
    });
});

describe("messages: the bubble body", () => {
  it("is a long-press only Pressable, so the controls inside stay reachable", () => {
    const bubble = tagProps(readSource(BUBBLE), "Pressable").find((t) =>
      /\bonLongPress=/.test(t.props),
    );
    expect(bubble).toBeDefined();
    expect(bubble!.props).not.toMatch(/\bonPress=/);
  });
});

describe("messages: controls report", () => {
  it("lists the known gaps and the controls without a testID (never fails on them)", () => {
    const missing = FILES.flatMap((f) =>
      controlsWithoutTestId(readSource(f)).map((c) => `${f}:${c.line} <${c.tag}>`),
    );
    // eslint-disable-next-line no-console
    console.log(
      `KNOWN_GAPS: ${JSON.stringify(KNOWN_GAPS)}\nmissing testIDs:\n${missing.join("\n")}`,
    );
    expect(Array.isArray(missing)).toBe(true);
  });
});
