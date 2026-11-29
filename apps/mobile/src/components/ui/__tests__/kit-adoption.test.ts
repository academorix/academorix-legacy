import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// FS-3 (frontend sweep): screens use the kit's field and toggle rows, not their own copies.
describe("kit adoption (FS-3)", () => {
  const FIELDS = [
    "../../../../app/staff/(desk)/register.tsx",
    "../../../../app/front-desk/credentials.tsx",
    "../../onboarding/arrival-steps.tsx",
    "../../../../app/staff/(me)/expense-new.tsx",
  ];
  it("labelled text fields are the kit's FormField, not a hand-built TextField", () => {
    for (const f of FIELDS) {
      const s = read(f);
      expect(s, f).toContain("<FormField");
      expect(s, f).not.toContain("<TextField");
    }
  });

  const TOGGLES = [
    "../../../../app/community/compose.tsx",
    "../../../../app/match/[fixtureId]/live.tsx",
    "../../../../app/ai/permissions.tsx",
  ];
  it("a toggle row with a title and a hint is the kit's SwitchRow", () => {
    for (const f of TOGGLES) expect(read(f), f).toContain("<SwitchRow");
  });
});

// FS-3, second half: stop adding new copies. Outside the kit, a screen or component that draws
// HeroUI's raw `TextField` or `Switch` is a hand-built copy of `FormField` / `DateField` /
// `SwitchRow`. No copy is left (ACA-1181); a new one is a failure, not a new allow-list entry.
describe("no new copies of the kit's field and toggle rows (FS-3)", () => {
  const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) return walk(p);
      return name.endsWith(".tsx") && !name.endsWith(".test.tsx") ? [p] : [];
    });
  const files = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "src", "components"))]
    .map((p) => relative(ROOT, p).split("\\").join("/"))
    .filter((p) => !p.startsWith("components/ui/"));
  const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

  // ACA-1181: the last copies moved onto the kit (DateField's picker slot, SwitchRow's whole-row
  // press, children and leading slots). Both lists are empty and stay empty.
  const TEXT_FIELD_ALLOWED = new Set<string>([]);
  const SWITCH_ALLOWED = new Set<string>([]);

  it("the last copies use the kit's pieces (ACA-1181)", () => {
    expect(src("src/components/shared/native-date-field.tsx")).toContain("<DateField");
    for (const f of [
      "app/community/compose.tsx",
      "src/components/onboarding/coach-availability.tsx",
      "src/components/staff/me-photo-where.tsx",
    ]) {
      expect(src(f), f).toContain("<SwitchRow");
    }
  });

  it("raw TextField appears only in the listed files", () => {
    const users = files.filter((f) => /<TextField\b/.test(src(f)));
    expect(users.filter((f) => !TEXT_FIELD_ALLOWED.has(f))).toEqual([]);
  });

  it("raw Switch appears only in the listed files", () => {
    const users = files.filter((f) => /<Switch\b/.test(src(f)));
    expect(users.filter((f) => !SWITCH_ALLOWED.has(f))).toEqual([]);
  });

  it("the allow-lists are empty", () => {
    expect([...TEXT_FIELD_ALLOWED]).toEqual([]);
    expect([...SWITCH_ALLOWED]).toEqual([]);
  });
});

// Row 4.34 C / D (audit #28a, #44): sheets are native formSheet routes or the kit's BottomSheet, and
// dates use the Pro DatePicker / DateTimePicker. React Native's own `Modal` is left only where the
// content is not a sheet (the full-screen camera), and the community date picker is gone; the list
// may only shrink.
describe("no new RN Modal sheets or community date pickers (4.34, audit #28a, #44)", () => {
  const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) return walk(p);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
    });
  const files = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "src", "components"))].map((p) =>
    relative(ROOT, p).split("\\").join("/"),
  );
  const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
  const importsModal = (s: string) =>
    /import\s*\{[^}]*\bModal\b[^}]*\}\s*from\s*"react-native"/.test(s);

  const MODAL_ALLOWED = new Set([
    // A full-screen camera, not a sheet (audit #28c: keep).
    "src/components/safety/qr-scanner.tsx",
  ]);

  it("React Native's Modal is imported only by the listed files", () => {
    const users = files.filter((f) => importsModal(src(f)));
    expect(users.filter((f) => !MODAL_ALLOWED.has(f))).toEqual([]);
  });

  it("the Modal allow-list holds no file that has already moved", () => {
    for (const f of MODAL_ALLOWED) expect(importsModal(src(f)), f).toBe(true);
  });

  it("no file imports the community date picker (the Pro pickers replace it)", () => {
    const users = files.filter((f) => src(f).includes("@react-native-community/datetimepicker"));
    expect(users).toEqual([]);
  });
});

describe("desk registration next steps (spec 054 8.5)", () => {
  it("after a registration the screen offers payment, the console and the desk, and does not just go back", () => {
    const s = read("../../../../app/staff/(desk)/register.tsx");
    expect(s).toContain("setRegistered(result)");
    expect(s).toContain('testID="desk.register.takePayment"');
    expect(s).toContain("<OpenInConsoleRow");
    expect(s).toContain('testID="desk.register.toDesk"');
    // The payment offer needs the first invoice and the server-granted permission.
    expect(s).toContain("invoice && canPay");
    // The registration's own success path no longer closes the screen.
    expect(s.slice(s.indexOf("onSuccess:"), s.indexOf("onError:"))).not.toContain("router.back()");
  });
});

// Row 4.24 / audit #27: an empty list or section is the kit's `Empty` (compact in a card or a
// section), with a brand pictogram, never a bare line of muted text.
describe("designed empties, not bare text (4.24, audit #27)", () => {
  const EMPTIES: Record<string, string> = {
    "../../../../app/tours.tsx": "mobile.tours.empty",
    "../../../../app/development/skills/index.tsx": "mobile.skills.noChallenges",
    "../../../../app/ai/usage.tsx": "mobile.ai.usage.noMembers",
    "../../../../app/community/emoji.tsx": "mobile.community.emoji.none",
    "../../../../app/wallet.tsx": "mobile.wallet.emptyCredit",
    "../../../../app/medical/[athleteId].tsx": "mobile.medical.noneRecorded",
    "../../../../app/return/[orderId].tsx": "mobile.return.noKit",
    "../../../../app/footbar/session/[id].tsx": "mobile.footbar.session.noSplits",
    "../../../../app/help/index.tsx": "support.help.noArticles",
    "../../../../app/ai/settings.tsx": "mobile.ai.settings.noConversations",
    "../../../../app/studio/lineup/[id].tsx": "mobile.studio.lineup.noSubs",
    "../../../../app/private-sessions/availability.tsx": "mobile.availability.none",
    "../../../../app/studio/event-map/[eventId].tsx": "console.studio.eventMap.noAthletes",
    // Third pass (ACA-314): the inline empties left in other groups' screens.
    "../../../../app/development/skills/[challengeId].tsx": "mobile.skills.boardEmpty",
    "../../goals/goals-list.tsx": "mobile.goals.noCurrent",
    "../../settings/coach-exceptions.tsx": "mobile.availability.exceptions.empty",
    "../../shop/loyalty-panel.tsx": "mobile.loyalty.empty.title",
    "../../studio/studio-ai.tsx": "mobile.studio.ai.empty",
    "../../studio/studio-ai-drafts.tsx": "mobile.studio.ai.empty",
    "../../coach/trial-sessions.tsx": "mobile.coach.today.trialsNone",
    "../../staff/today-academy.tsx": "mobile.staff.today.academy.noSessions",
    "../../../../app/facilities/index.tsx": "mobile.facilities.nothingFree",
    "../language-switcher.tsx": "mobile.picker.noMatches",
  };
  // A file with more than one designed empty lists its other keys here.
  const MORE: Record<string, string[]> = {
    "../../goals/goal-detail.tsx": [
      "mobile.goals.detail.noCheckIns",
      "mobile.goals.detail.noCheers",
    ],
  };
  const pairs = [
    ...Object.entries(EMPTIES),
    ...Object.entries(MORE).flatMap(([f, keys]) => keys.map((k) => [f, k] as const)),
  ];
  it("each listed empty message is drawn by <Empty compact>", () => {
    for (const [f, key] of pairs) {
      const s = read(f);
      const k = key.replace(/\./g, "\\.");
      // Props may sit on one line or one per line (oxfmt wraps a long element).
      expect(s, `${f} ${key}`).toMatch(
        new RegExp(`<Empty\\s+compact\\b[^>]*title=\\{t\\("${k}"\\)\\}`),
      );
      expect(s, `${f} ${key}`).not.toMatch(new RegExp(`<Text[^>]*>\\s*\\{t\\("${k}"\\)\\}`));
    }
  });

  it("the guides screen refreshes on a pull", () => {
    expect(read("../../../../app/tours.tsx")).toContain("onRefresh=");
  });
});
