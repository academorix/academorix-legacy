/*
 * Audit HIGH c (ACA-1987 recut, 28 Nov): the Website editor stopped opening as a work surface in
 * ConsoleShellV2, the default frame. That frame reads the work surface from its own registry
 * (`WorkSurfaceProvider` / `useWorkSurface` in `platform/shell/work-surface`), while the editor
 * only declared itself through the old shell's layout slots. These tests pin the editor's side:
 * what it declares (the place and the four views), what the V2 registry makes of it (through the
 * same rules `useWorkSurface` applies, from `work-surface-model`), and that `EditorBody` makes the
 * call inside the V2 frame's provider.
 *
 * The console's tests run under `node --test`, which cannot load `.tsx`; the hook itself is
 * pinned by the wiring checks at the end.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { currentView, declaredCrumbs, viewsKey } from "#components/platform/shell/work-surface-model.ts";

import { EDITOR_SURFACES, editorWorkSurface } from "../editor-work-surface";
import type { PreviewSurface } from "../website-model";

const label = (id: PreviewSurface) => `view:${id}`;
const desktop = (
  surface: PreviewSurface,
  pageName = "Home",
  onSurface: (s: PreviewSurface) => void = () => {},
) => editorWorkSurface({ phone: false, title: "Website", pageName, surface, label, onSurface });

/** What `useWorkSurface` registers for the given options (work-surface.tsx, same rules). */
function registered(options: ReturnType<typeof editorWorkSurface>) {
  const views = options.views ?? [];
  const crumbs = declaredCrumbs(options.crumbs);
  return {
    views: views.map((v) => v.id),
    view: currentView(views, options.view),
    crumbs,
    hideHeader: options.hideHeader ?? (views.length > 0 || crumbs !== null),
  };
}

describe("what the Website editor declares as a work surface", () => {
  it("on desktop: the place said once (Website › page) and the four views, the shown one chosen", () => {
    const options = desktop("email");
    assert.deepEqual(options.crumbs, ["Website", "Home"]);
    assert.deepEqual(options.views, [
      { id: "website", label: "view:website" },
      { id: "app", label: "view:app" },
      { id: "email", label: "view:email" },
      { id: "invoice", label: "view:invoice" },
    ]);
    assert.equal(options.view, "email");
    assert.equal(options.hideHeader, undefined);
  });

  it("with no page yet the place is the editor alone", () => {
    assert.deepEqual(desktop("website", "").crumbs, ["Website"]);
  });

  it("a view chosen in the top bar reaches the editor; an unknown id is ignored", () => {
    const chosen: PreviewSurface[] = [];
    const options = desktop("website", "Home", (s: PreviewSurface) => {
      chosen.push(s);
    });
    options.onView?.("invoice");
    options.onView?.("nope");
    assert.deepEqual(chosen, ["invoice"]);
  });

  it("on a phone nothing goes to the top bar (the canvas is the screen)", () => {
    const options = editorWorkSurface({
      phone: true,
      title: "Website",
      pageName: "Home",
      surface: "website",
      label,
      onSurface: () => {},
    });
    assert.deepEqual(options, {});
  });

  it("the four views are the editor's surfaces, in order", () => {
    assert.deepEqual([...EDITOR_SURFACES], ["website", "app", "email", "invoice"]);
  });
});

describe("ConsoleShellV2 opens the site editor through its work surface", () => {
  it("registers the place, the views and the shown view, and hides the page header (W2, W3)", () => {
    assert.deepEqual(registered(desktop("website")), {
      views: ["website", "app", "email", "invoice"],
      view: "website",
      crumbs: ["Website", "Home"],
      hideHeader: true,
    });
    assert.equal(registered(desktop("invoice")).view, "invoice");
  });

  it("a new render with the same views and place does not re-register", () => {
    assert.equal(viewsKey(desktop("website").views), viewsKey(desktop("email").views));
  });

  it("EditorBody registers with the shell's work surface, using these options", () => {
    const src = readFileSync(new URL("../editor.tsx", import.meta.url), "utf8");
    assert.match(
      src,
      /import \{ useWorkSurface as useShellWorkSurface \} from "@\/components\/platform\/shell\/work-surface";/,
    );
    const body = src.slice(src.indexOf("function EditorBody("));
    assert.ok(body.length > 0, "EditorBody is gone");
    assert.match(
      body,
      /useShellWorkSurface\(\s*editorWorkSurface\(\{\s*phone,\s*title: t\("console\.website\.title"\),\s*pageName,\s*surface,/,
    );
    assert.match(body, /onSurface: setSurface,/);
  });

  it("the V2 frame provides the work surface the editor registers with and reads it back", () => {
    const v2 = readFileSync(
      new URL("../../platform/shell/console-shell-v2.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      v2,
      /<WorkSurfaceProvider>\s*<Frame>\{children\}<\/Frame>\s*<\/WorkSurfaceProvider>/,
    );
    assert.match(v2, /const workSurface = useWorkSurfaceRegistration\(\);/);
    const bar = readFileSync(new URL("../../platform/shell/top-bar.tsx", import.meta.url), "utf8");
    assert.match(bar, /<WorkSurfaceCrumbs /);
    assert.match(bar, /<WorkSurfaceViews \/>/);
  });
});

describe("the old shell keeps the editor's work surface (the hunks the recut dropped)", () => {
  it("folds the rail on a work surface and draws the editor's breadcrumb and views slots", () => {
    const shell = readFileSync(new URL("../../dashboard/shell.tsx", import.meta.url), "utf8");
    assert.match(
      shell,
      /const workRail = useWorkRail\(\{\s*active: layout\.workSurface && wide && !inSettings,/,
    );
    assert.match(shell, /<WorkRailOverlay rail=\{workRail\}>/);
    assert.match(shell, /ref=\{setBreadcrumbEl\}/);
    assert.match(shell, /ref=\{setViewsEl\}/);
    assert.match(shell, /lg && !layout\.breadcrumbDeclared \? \(\s*<HeaderBreadcrumb/);
  });
});
