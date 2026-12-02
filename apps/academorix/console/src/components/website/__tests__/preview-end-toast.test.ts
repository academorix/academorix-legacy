import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * ACA-2463 follow-up (AGENTS rule 4): a failed `DELETE /sites/preview` is a danger toast through
 * the console's notify, never swallowed and never blocking. The API package's tracker reports a
 * failure once and a success never (`packages/academorix/api/src/core/react/__tests__/website.test.ts`); these
 * checks pin the console's two callers to `notify.apiError`, which is always a danger toast.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const en = JSON.parse(
  read("../../../../../../../packages/figentra/i18n/assets/lang/en.json"),
) as Record<string, string>;

describe("a preview that could not be ended is surfaced", () => {
  it("sign-out passes notify.apiError and goes on to end the session", () => {
    const session = read("../../console-session/console-session.tsx");
    assert.match(session, /import \{ notify \} from "@\/components\/platform\/notify"/);
    const signOut = session.slice(session.indexOf("const signOut = useCallback"));
    assert.match(signOut, /await endSitePreviewIfOpen\(api, \(e\) => notify\.apiError\(e\)\);/);
    const ending = signOut.indexOf("endSitePreviewIfOpen(api,");
    assert.ok(
      ending > 0 && ending < signOut.indexOf("await endSession()"),
      "the preview ends while the session still works",
    );
  });

  it("the editor closing passes notify.apiError to useSitePreview", () => {
    const editor = read("../editor.tsx");
    assert.match(
      editor,
      /useSitePreview\(!!siteOrigin, \{ onEndFailed: reportPreviewEndFailed \}\)/,
    );
    assert.match(
      editor,
      /const reportPreviewEndFailed = \(e: unknown\) => \{\s*notify\.apiError\(e\);/,
    );
  });

  it("notify.apiError is a danger toast", () => {
    assert.match(
      read("../../../../../../../packages/platform/web-ui/src/core/feedback/notify.ts"),
      /return sharedNotify\.danger\(message, timed\("danger"/,
    );
  });

  it("the coded sentence exists in the source catalogue", () => {
    assert.ok(en["error.code.marketing_preview_could_not_be_ended"]?.trim());
  });
});
