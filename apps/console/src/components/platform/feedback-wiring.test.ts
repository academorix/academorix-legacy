import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// ui.md "Feedback": the console's notify is the shared one (the look, the durations, the promise flow).
test("notify.ts uses the shared notify and no direct HeroUI toast", () => {
  const notify = read("./notify.ts");
  assert.match(notify, /from "@academorix\/ui\/web"/);
  assert.doesNotMatch(notify, /from "@heroui\/react"/);
  assert.doesNotMatch(notify, /\btoast\.(success|danger|info|warning)\(/);
});

// check-5 (must-fix): the console's documented `timeout` override must reach the shared notify, which honours it:
// the desktop app's "update ready, Restart" toast passes `timeout: 0` and must stay until closed. The options go
// through `timed` (ACA-1710: Ops' times and keep-longer), which keeps a caller's own `timeout` first.
test("every console notify kind forwards its options, timeout included, to the shared notify", () => {
  const notify = read("./notify.ts");
  for (const kind of ["success", "info", "warning", "danger"])
    assert.match(
      notify,
      new RegExp(
        `${kind}: \\(message: ReactNode, o\\?: NotifyOptions\\) =>\\s*sharedNotify\\.${kind}\\(message, timed\\("${kind}", o\\)\\)`,
      ),
    );
  assert.match(notify, /timeout\?: number;/);
  assert.match(notify, /toastTimeout\(kind, \{ timeout: o\?\.timeout,/);
  assert.match(read("../dashboard/desktop-menu.tsx"), /timeout: 0,/);
  assert.match(read("../../../../../packages/academorix/ui/src/web/notify.tsx"), /o\.timeout \?\?/);
});

// ACA-2041: the console's toasts and notices take the shared look; nothing in the console styles them.
test("styles.css imports the shared feedback layer last and defines no toast or notice style", () => {
  const css = read("../../styles.css");
  const imports = [...css.matchAll(/^@import "([^"]+)";/gm)].map((m) => m[1]);
  assert.equal(imports.at(-1), "@academorix/ui/feedback.css");
  assert.ok(imports.indexOf("@heroui/styles") < imports.indexOf("@academorix/ui/feedback.css"));
  assert.ok(
    imports.indexOf("@academorix/theming/roles.css") <
      imports.indexOf("@academorix/ui/feedback.css"),
  );
  // Comments may name a toast; a rule may not.
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(rules, /\.(toast|alert)[\w-]*\s*[{,:[]/);
  assert.doesNotMatch(rules, /\[data-(kind|feedback)/);
});

test("the one toast region is the shared NotifyRegion (bottom centre, 460 px, three at most)", () => {
  const providers = read("../../app/providers.tsx");
  assert.match(providers, /import \{ NotifyRegion \} from "@academorix\/ui\/web"/);
  assert.match(providers, /<NotifyRegion \/>/);
  assert.doesNotMatch(providers, /Toast\.Provider/);
  const shared = read("../../../../../packages/academorix/ui/src/web/notify.tsx");
  assert.match(shared, /placement="bottom"/);
  assert.match(shared, /NOTIFY_WIDTH = 460/);
});

test("Notice is a HeroUI Alert with the six feedback statuses and no hand-styled tint", () => {
  const notice = read("./notice.tsx");
  assert.match(notice, /import \{ Alert, Button, Spinner \} from "@heroui\/react"/);
  assert.match(notice, /<Alert\b/);
  assert.match(notice, /<Alert\.Indicator/);
  for (const kind of ["info", "success", "warning", "danger", "ai", "loading"])
    assert.match(notice, new RegExp(`\\b${kind}: \\{ icon:`));
  // The tint comes from feedback.css, never a `bg-*-soft` class here.
  assert.doesNotMatch(notice, /bg-[a-z]+-soft/);
  assert.doesNotMatch(notice, /border-[a-z]+-soft-foreground/);
  // Only danger interrupts a screen reader.
  // (noticeRole in feedback-rules.ts: danger is "alert", every other kind "status".)
  assert.match(notice, /role=\{role \?\? noticeRole\(kind\)\}/);
});
