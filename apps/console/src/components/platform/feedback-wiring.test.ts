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
// the desktop app's "update ready, Restart" toast passes `timeout: 0` and must stay until closed.
test("every console notify kind forwards its options, timeout included, to the shared notify", () => {
  const notify = read("./notify.ts");
  for (const kind of ["success", "info", "warning", "danger"])
    assert.match(
      notify,
      new RegExp(
        `${kind}: \\(message: ReactNode, o\\?: NotifyOptions\\) => sharedNotify\\.${kind}\\(message, o\\)`,
      ),
    );
  assert.match(notify, /timeout\?: number;/);
  assert.match(read("../dashboard/desktop-menu.tsx"), /timeout: 0,/);
  assert.match(read("../../../../../packages/academorix/ui/src/web/notify.tsx"), /o\.timeout \?\?/);
});
