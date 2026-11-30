/**
 * The desk pickup screen shows the academy's offline instruction (the warning and the fallback
 * text) even while the board has not loaded, offline: the notice is built before the pending gate
 * and the gate returns it when there is no board and the phone is offline.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../..", import.meta.url));
const screen = readFileSync(
  join(root, "src", "src", "app", "staff", "(desk)", "pickup.tsx"),
  "utf8",
);

describe("desk pickup, offline with no board", () => {
  it("builds the offline notice before the pending gate", () => {
    const notice = screen.indexOf("const offlineNotice = !online");
    const gate = screen.indexOf("if (!board.data)");
    expect(notice).toBeGreaterThan(0);
    expect(gate).toBeGreaterThan(notice);
  });

  it("returns the notice, with the warning and the academy's fallback text, when offline with no board", () => {
    expect(screen).toContain("if (!board.data && offlineNotice)");
    const gate = screen.slice(screen.indexOf("if (!board.data && offlineNotice)"));
    expect(gate.slice(0, 260)).toContain("{offlineNotice}");
    // The notice itself holds the warning and the written instruction.
    expect(screen).toContain('t("mobile.desk.pickup.offlineTitle")');
    expect(screen).toContain("pickupFallbackText(settings.data?.entries)");
  });

  it("still shows the pending state when online with no board yet", () => {
    expect(screen).toMatch(/if \(!board\.data\)\s*return <QueryPending/);
  });
});
