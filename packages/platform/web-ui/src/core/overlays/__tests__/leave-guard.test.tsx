import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions";
import { I18nProvider } from "@academorix/i18n/react";
import { renderToStaticMarkup } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { ConfirmDialogProps } from "../confirm-dialog";
import type { ConfirmSpec } from "../confirm-spec";
import { useLeaveGuard, type LeaveGuard } from "../leave-guard";

/*
 * The guard is rendered inside a static data router (useBlocker needs one) with a stand-in dialog,
 * so what is checked is the guard's own rule: a clean page runs an in-page action straight away, the
 * prompt it hands out is the dialog the caller passed (the console passes its own), and that dialog
 * carries the discard words, closed, until something asks.
 */

const EN = { "console.drawer.discard.title": "Discard unsaved changes?" };

interface Seen {
  guard?: LeaveGuard;
  spec?: ConfirmSpec | null;
  open?: boolean;
}

function renderGuard(dirty: boolean, seen: Seen) {
  const Dialog = (props: ConfirmDialogProps) => {
    seen.open = props.isOpen;
    seen.spec = props.spec;
    return <i data-dialog />;
  };
  const Page = () => {
    seen.guard = useLeaveGuard(dirty, Dialog);
    return seen.guard.prompt;
  };
  const routes = [{ path: "/", Component: Page }];
  const { query } = createStaticHandler(routes);
  return query(new Request("http://localhost/")).then((context) => {
    if (context instanceof Response) throw new Error("redirected");
    const router = createStaticRouter(routes, context);
    return renderToStaticMarkup(
      <I18nProvider catalogs={{ en: EN }} locale="en" locales={ACADEMORIX_LOCALES}>
        <StaticRouterProvider context={context} hydrate={false} router={router} />
      </I18nProvider>,
    );
  });
}

describe("useLeaveGuard", () => {
  it("runs an in-page action straight away when nothing is unsaved", async () => {
    const seen: Seen = {};
    await renderGuard(false, seen);
    const action = vi.fn();
    seen.guard?.guard(action);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("hands out the caller's dialog, closed, with the discard words", async () => {
    const seen: Seen = {};
    const html = await renderGuard(true, seen);
    expect(html).toContain("data-dialog");
    expect(seen.open).toBe(false);
    expect(seen.spec?.title).toBe("Discard unsaved changes?");
  });
});
