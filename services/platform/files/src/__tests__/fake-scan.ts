import { fakeRecorder } from "@academorix/backend-kit/fake-recorder";

import { overrideScanProvider, type Verdict } from "../modules/files/actions/scan.action";

/*
 * Virus-scan fake for `encore test` (provider-fakes brief, step 2): every `scan(objectKey)` is
 * recorded and answers `clean`, unless scripted: `failNext("infected", { key })` answers that
 * verdict once, `"pending"` answers no verdict yet (GuardDuty still scanning) and `"error"`
 * throws like an unreachable provider. Scripted answers are not recorded as scans.
 * Usage: `const av = fakeScan(); … av.assertSent({ key }); afterEach(av.restore)`.
 */
export interface ScanMatch {
  /** Exact object key, or a prefix ending in `/`. */
  key: string;
}

export type ScanScript = Exclude<Verdict, "clean"> | "pending" | "error";

const matches = (key: string, m: ScanMatch) =>
  m.key.endsWith("/") ? key.startsWith(m.key) : key === m.key;

export function fakeScan() {
  const rec = fakeRecorder<string, ScanMatch, ScanScript>("virus scan", matches);
  overrideScanProvider({
    name: "fake",
    async scan(key) {
      const scripted = rec.takeFailure(key);
      if (scripted === "error") throw new Error("fake scan provider unavailable");
      if (scripted === "pending") return null;
      if (scripted) return scripted;
      rec.record(key);
      return "clean";
    },
  });
  return { ...rec.api, restore: () => overrideScanProvider(null) };
}
