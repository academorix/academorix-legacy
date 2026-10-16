import { instrumentProvider } from "../../lib/fakes";
import {
  localProvider,
  overrideScanProvider,
  restoreScanProvider,
  type ScanProvider,
  type Verdict,
} from "./scan";

/*
 * Virus-scan fake for `encore test`: every `scan(objectKey)` is recorded as `{ method: "scan",
 * args: [objectKey] }` and answered by the deterministic local scanner (EICAR ⇒ infected), unless
 * scripted: `verdict("clean" | "infected" | "unscannable" | null)` answers every scan with that
 * verdict (`null` = still pending, like GuardDuty before its tag lands). `failNext` makes the
 * scan throw like an unreachable scanner.
 */
export function fakeScan() {
  const fake = instrumentProvider<ScanProvider>("scan", localProvider, {
    error: (reason) => new Error(`scan provider: ${reason}`),
  });
  overrideScanProvider(fake.provider);
  return {
    ...fake,
    /** Answer every scan with `v` (null = no verdict yet). */
    verdict(v: Verdict | null) {
      fake.respondWith("scan", async () => v);
    },
    restore: restoreScanProvider,
  };
}
