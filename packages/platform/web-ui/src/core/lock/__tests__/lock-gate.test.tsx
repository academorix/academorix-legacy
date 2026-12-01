import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { LockGate } from "../lock-gate";
import { createSessionLock, type LockChannel } from "../lock-store";

/*
 * While locked, nothing of the page is rendered behind the lock screen (ui.md "Lock screen"): the
 * gate renders the lock screen INSTEAD of the shell and its routes, so they unmount and their
 * query observers go with them. Checked with the page's own render function: it is not called at
 * all while locked, here or when another tab locked.
 */

function fakeChannelPair(): [LockChannel, LockChannel] {
  const listeners: [Set<(e: { data: unknown }) => void>, Set<(e: { data: unknown }) => void>] = [
    new Set(),
    new Set(),
  ];
  const end = (mine: 0 | 1): LockChannel => ({
    postMessage: (m) => {
      for (const l of listeners[mine === 0 ? 1 : 0]) l({ data: m });
    },
    addEventListener: (_t, l) => listeners[mine].add(l),
    removeEventListener: (_t, l) => listeners[mine].delete(l),
    close: () => listeners[mine].clear(),
  });
  return [end(0), end(1)];
}

function render(store: ReturnType<typeof createSessionLock>, locked?: boolean) {
  const routes = vi.fn(() => <p>athletes and medical cards</p>);
  const Routes = routes;
  const html = renderToStaticMarkup(
    <LockGate
      lockScreen={<main aria-label="Lock screen">Unlock</main>}
      store={store}
      {...(locked === undefined ? {} : { locked })}
    >
      <Routes />
    </LockGate>,
  );
  return { html, routes };
}

describe("lock gate (routes unmounted while locked)", () => {
  it("renders the page while unlocked", () => {
    const r = render(createSessionLock());
    expect(r.html).toContain("athletes and medical cards");
    expect(r.html).not.toContain("Lock screen");
    expect(r.routes).toHaveBeenCalledTimes(1);
  });

  it("renders only the lock screen once locked: the routes are not rendered at all", () => {
    const store = createSessionLock();
    store.lock("manual");
    const r = render(store);
    expect(r.html).toContain('aria-label="Lock screen"');
    expect(r.html).not.toContain("athletes and medical cards");
    expect(r.routes).not.toHaveBeenCalled();
  });

  it("a lock in another tab of the same session unmounts this tab's routes too", () => {
    const [a, b] = fakeChannelPair();
    const here = createSessionLock({ channel: a, sessionId: "ses_one" });
    const there = createSessionLock({ channel: b, sessionId: "ses_one" });
    there.lock("idle");
    const r = render(here);
    expect(r.routes).not.toHaveBeenCalled();
    expect(r.html).toContain("Unlock");
  });

  it("the app's server answer locks the page before the store has caught up", () => {
    const r = render(createSessionLock(), true);
    expect(r.routes).not.toHaveBeenCalled();
  });

  it("an unlock brings the page back", () => {
    const store = createSessionLock();
    store.lock("manual");
    store.markUnlocked();
    expect(render(store).routes).toHaveBeenCalledTimes(1);
  });
});
