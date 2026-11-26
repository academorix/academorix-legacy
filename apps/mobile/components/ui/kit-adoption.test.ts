import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// FS-3 (frontend sweep): screens use the kit's field and toggle rows, not their own copies.
describe("kit adoption (FS-3)", () => {
  const FIELDS = [
    "../../app/staff/(desk)/register.tsx",
    "../../app/front-desk/credentials.tsx",
    "../onboarding/arrival-steps.tsx",
    "../../app/staff/(me)/expense-new.tsx",
  ];
  it("labelled text fields are the kit's FormField, not a hand-built TextField", () => {
    for (const f of FIELDS) {
      const s = read(f);
      expect(s, f).toContain("<FormField");
      expect(s, f).not.toContain("<TextField");
    }
  });

  const TOGGLES = [
    "../../app/community/compose.tsx",
    "../../app/match/[fixtureId]/live.tsx",
    "../../app/ai/permissions.tsx",
  ];
  it("a toggle row with a title and a hint is the kit's SwitchRow", () => {
    for (const f of TOGGLES) expect(read(f), f).toContain("<SwitchRow");
  });
});

// FS-3, second half: stop adding new copies. Outside the kit, a screen or component that draws
// HeroUI's raw `TextField` or `Switch` is a hand-built copy of `FormField` / `SwitchRow`. The
// files below are the copies left today (each with its reason); the list may only shrink.
describe("no new copies of the kit's field and toggle rows (FS-3)", () => {
  const ROOT = fileURLToPath(new URL("../../", import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) return walk(p);
      return name.endsWith(".tsx") && !name.endsWith(".test.tsx") ? [p] : [];
    });
  const files = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "components"))]
    .map((p) => relative(ROOT, p).split("\\").join("/"))
    .filter((p) => !p.startsWith("components/ui/"));
  const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

  const TEXT_FIELD_ALLOWED = new Set([
    // The date field wraps a picker, not a text input: FormField has no picker slot.
    "components/shared/native-date-field.tsx",
  ]);
  const SWITCH_ALLOWED = new Set([
    // A pressable tag row inside a list card (the whole row toggles).
    "app/community/compose.tsx",
    // A day row whose children are time windows and an add button, inside a ListGroup.
    "components/onboarding/coach-availability.tsx",
    // A row with a leading tile and capped font scaling.
    "components/staff/me-photo-where.tsx",
  ]);

  it("raw TextField appears only in the listed files", () => {
    const users = files.filter((f) => /<TextField\b/.test(src(f)));
    expect(users.filter((f) => !TEXT_FIELD_ALLOWED.has(f))).toEqual([]);
  });

  it("raw Switch appears only in the listed files", () => {
    const users = files.filter((f) => /<Switch\b/.test(src(f)));
    expect(users.filter((f) => !SWITCH_ALLOWED.has(f))).toEqual([]);
  });

  it("the allow-lists hold no file that has already moved to the kit", () => {
    for (const f of TEXT_FIELD_ALLOWED) expect(src(f), f).toMatch(/<TextField\b/);
    for (const f of SWITCH_ALLOWED) expect(src(f), f).toMatch(/<Switch\b/);
  });
});

describe("desk registration next steps (spec 054 8.5)", () => {
  it("after a registration the screen offers payment, the console and the desk, and does not just go back", () => {
    const s = read("../../app/staff/(desk)/register.tsx");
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
    "../../app/tours.tsx": "mobile.tours.empty",
    "../../app/development/skills/index.tsx": "mobile.skills.noChallenges",
    "../../app/ai/usage.tsx": "mobile.ai.usage.noMembers",
    "../../app/community/emoji.tsx": "mobile.community.emoji.none",
    "../../app/wallet.tsx": "mobile.wallet.emptyCredit",
    "../../app/medical/[athleteId].tsx": "mobile.medical.noneRecorded",
    "../../app/return/[orderId].tsx": "mobile.return.noKit",
  };
  it("each listed empty message is drawn by <Empty compact>", () => {
    for (const [f, key] of Object.entries(EMPTIES)) {
      const s = read(f);
      expect(s, f).toMatch(
        new RegExp(`<Empty compact[^>]*title=\\{t\\("${key.replace(/\./g, "\\.")}"\\)\\}`),
      );
      expect(s, f).not.toMatch(
        new RegExp(`<Text[^>]*>\\{t\\("${key.replace(/\./g, "\\.")}"\\)\\}`),
      );
    }
  });

  it("the guides screen refreshes on a pull", () => {
    expect(read("../../app/tours.tsx")).toContain("onRefresh=");
  });
});
