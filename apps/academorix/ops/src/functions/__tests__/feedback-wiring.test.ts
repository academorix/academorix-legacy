import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// apps/academorix/help/src/internal/standards/ui.md "Feedback" (ACA-2039): Ops raises every toast through the ONE shared notify
// (`@academorix/ui/web`), with the shared rules, region and look; it keeps no copy of its own.
const NOTIFY_USERS = [
  "../../app.tsx",
  "../../components/module-flags/module-flags.tsx",
  "../../screens/calculator.tsx",
  "../../screens/website/ui.tsx",
];

test("Ops toasts use the shared notify and region, never a local copy or HeroUI's toast", () => {
  const app = read("../../app.tsx");
  assert.match(app, /import \{[^}]*\bNotifyRegion\b[^}]*\} from "@academorix\/ui\/web";/);
  assert.match(app, /<NotifyRegion \/>/);
  assert.doesNotMatch(app, /Toast\.Provider/);
  for (const f of NOTIFY_USERS) {
    const src = read(f);
    assert.match(src, /import \{[^}]*\bnotify\b[^}]*\} from "@academorix\/ui\/web";/, f);
    assert.doesNotMatch(src, /lib\/notify"/, f);
    assert.doesNotMatch(src, /\btoast\.(success|danger|info|warning)\(/, f);
  }
  assert.equal(existsSync(new URL("../notify.tsx", import.meta.url)), false);
  assert.equal(existsSync(new URL("../feedback.ts", import.meta.url)), false);
});

test("the shared look: Ops imports the feedback stylesheet last, after the theming layer", () => {
  const css = read("../../styles/styles.css");
  const at = css.indexOf('@import "@academorix/ui/feedback.css";');
  assert.ok(at > 0, "styles.css imports @academorix/ui/feedback.css");
  assert.ok(at > css.indexOf('@import "@academorix/theming/roles.css";'));
  assert.ok(at > css.indexOf('@import "@academorix/theming/surfaces.css";'));
});

test("the signed-in Ops shell mounts the bridge that hands notify its live settings", () => {
  assert.match(read("../../app.tsx"), /<FeedbackSettingsBridge \/>/);
  const bridge = read("../../components/feedback-settings/feedback-settings.tsx");
  // One read, the user-scope Effective Set (it carries the platform values); never the operator-only platform scope.
  assert.match(bridge, /useEffectiveSettings\("user"\)/);
  assert.doesNotMatch(bridge, /useEffectiveSettings\("platform"\)/);
  assert.match(bridge, /from "@academorix\/ui\/feedback";/);
  assert.match(bridge, /feedbackSettingsFrom\(/);
  assert.match(bridge, /configureNotify\(settings\)/);
});

// The server registry (services/platform/config/src/modules/flags/functions/settings.function.ts, via the Settings Service) and the shared client clamps agree on every
// default and bound, so Ops can never store a time the apps would throw away.
test("the generated settings registry and the shared clamps agree", () => {
  const shared = read("../../../../../../packages/shared/ui/core/src/core/feedback.ts");
  const generated = read(
    "../../../../../../packages/academorix/api/src/core/generated/settings.ts",
  );
  const form = generated.slice(generated.indexOf("export const SETTINGS_FORM"));
  const num = (src: string, re: RegExp, what: string) => {
    const m = re.exec(src);
    assert.ok(m, what);
    return Number(m[1]);
  };
  for (const kind of ["success", "info", "warning", "withAction"]) {
    const key = `ui.feedback.toastMs.${kind}`;
    // Each entry is `"<key>": formMeta("<key>", { … }),` (the generated file writes it compactly).
    const start = form.indexOf(`formMeta("${key}", {`);
    assert.ok(start >= 0, `${key} is in the generated registry`);
    const entry = form.slice(start, form.indexOf("\n  }),", start));
    const bounds = new RegExp(`\\n  ${kind}: \\{ min: (\\d+), max: (\\d+) \\},`).exec(shared);
    assert.ok(bounds, `${kind} bounds in @academorix/ui/feedback`);
    assert.equal(num(entry, /"min": (\d+)/, `${key} min`), Number(bounds[1]), `${key} min`);
    assert.equal(num(entry, /"max": (\d+)/, `${key} max`), Number(bounds[2]), `${key} max`);
    assert.equal(
      num(entry, /"default": (\d+)/, `${key} default`),
      num(shared, new RegExp(`\\n  ${kind}: (\\d+),`), `${kind} default`),
      `${key} default`,
    );
  }
  const keep = form.slice(form.indexOf('formMeta("accessibility.keepMessagesLonger", {'));
  assert.match(keep.slice(0, keep.indexOf("\n  }),")), /"default": false/);
});
