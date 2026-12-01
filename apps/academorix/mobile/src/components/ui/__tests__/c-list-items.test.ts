import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// FA-6b (ACA-806): the last three C-list items of the family and coach app audit stay built.
const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return walk(p);
    return name.endsWith(".tsx") && !name.endsWith(".test.tsx") ? [p] : [];
  });
const files = [...walk(join(ROOT, "src/app")), ...walk(join(ROOT, "src/components"))].map((p) =>
  relative(ROOT, p).split("\\").join("/"),
);

describe("C-list item 16: the day strip wears the library's chosen look", () => {
  const s = src("src/components/schedule/day-strip.tsx");
  it("sets no colours of its own on the chip", () => {
    expect(s).not.toMatch(/\bselectedColor=/);
    expect(s).not.toMatch(/\bunselectedColor=/);
    expect(s).not.toContain("useThemeColor");
  });
  it("is never an inverted chip", () => {
    expect(s).not.toContain("text-background");
    expect(s).not.toContain("bg-background");
    expect(s).toContain("text-accent-soft-foreground");
  });
});

describe("C-list items 23/24: library buttons, not hand-built pressables", () => {
  it("the compose remove buttons are icon Buttons with the scrim as Button.Background", () => {
    const s = src("src/app/community/compose.tsx");
    expect(s.match(/<Button\s+isIconOnly\s+variant="ghost"/g) ?? []).toHaveLength(2);
    expect(
      s.match(/background=\{<Button\.Background className="rounded-full bg-black\/60" \/>\}/g) ??
        [],
    ).toHaveLength(2);
    expect(s).not.toMatch(/className="[^"]*\bsize-7\b[^"]*bg-black\/60/);
  });
  it("the language sheet's Close is a ghost Button inside the bottom sheet", () => {
    const s = src("src/components/ui/language-switcher.tsx");
    expect(s).toMatch(
      /<Button\s+variant="ghost"\s+size="sm"[^>]*accessibilityLabel=\{t\("mobile\.language\.close"\)\}/,
    );
    expect(s).not.toMatch(
      /<PressableScale\s+accessibilityLabel=\{t\("mobile\.language\.close"\)\}/,
    );
    expect(s).toContain("<BottomSheet");
    expect(s).not.toMatch(/import \{[^}]*\bModal\b[^}]*\} from "react-native"/);
  });
  it("no screen or component draws a tertiary button", () => {
    const offenders = files.filter((f) => /variant="tertiary"/.test(src(f)));
    expect(offenders).toEqual([]);
  });
});

describe("C-list item 26: rows press with the library's feedback, not a dim", () => {
  const ROWS = [
    "src/components/safety/medical-card-view.tsx",
    "src/components/video/identity-review.tsx",
    "src/app/match/[fixtureId]/video-summary.tsx",
  ];
  it("each named row is a PressableFeedback with its highlight", () => {
    for (const f of ROWS) {
      const s = src(f);
      expect(s, f).toContain("<PressableFeedback");
      expect(s, f).toContain("<PressableFeedback.Highlight />");
    }
  });
  it("no screen or component dims a row with active:opacity-70", () => {
    const offenders = files.filter((f) => src(f).includes("active:opacity-70"));
    expect(offenders).toEqual([]);
  });
});
