import {
  LEGAL_GATE_KEYS,
  LEGAL_GATE_REFUSALS,
  legalGateOpen,
  type LegalGateKey,
} from "@academorix/domain";

/*
 * Legal v2.2 product gates (`@academorix/domain` legal-gates.ts): `legal.gates.clinicalNotes` and
 * `legal.gates.under13Accounts`, platform settings only an operator can change (audited by the
 * Settings Service), closed in production until legal clears them. A service asks here before the
 * gated act; the refusal is `failed_precondition` with the gate's own code.
 *
 * The service passes the way to read the platform values (`settings.platformValues`; Encore
 * attributes a `~encore/clients` call to the service whose code makes it), its environment's name
 * and how to refuse (`coded.failedPrecondition`; this module stays free of the Encore runtime, so
 * its test runs without one). Values are cached 60 s in the process. A read that fails gives the last good value, else
 * the environment's default (closed in production): a gate never opens on a guess.
 */

export type GateValuesReader = (keys: LegalGateKey[]) => Promise<Record<string, unknown>>;
export type GateLog = (message: string, data: Record<string, unknown>) => void;
/** The refusal a closed gate throws: the service's `coded.failedPrecondition`. */
export type GateRefusal = (
  code: (typeof LEGAL_GATE_REFUSALS)[LegalGateKey]["code"],
  message: string,
) => Error;

const TTL_MS = 60_000;

export interface LegalGateReader {
  /** Whether the gate is open now. */
  (key: LegalGateKey): Promise<boolean>;
  /** Throws the gate's `failed_precondition` refusal while it is closed. */
  require(key: LegalGateKey): Promise<void>;
  /** Tests (`encore test` only): pin the stored values, or `null` to read again. */
  setForTest(v: Partial<Record<LegalGateKey, string>> | null): void;
}

export function legalGateReader(
  read: GateValuesReader,
  envName: () => string | null | undefined,
  log: GateLog,
  refuse: GateRefusal,
): LegalGateReader {
  let cache: { at: number; values: Record<string, unknown> } | null = null;
  let pinned: Partial<Record<LegalGateKey, string>> | null = null;
  const values = async (): Promise<Record<string, unknown>> => {
    if (pinned) return pinned;
    if (!cache || Date.now() - cache.at >= TTL_MS) {
      try {
        cache = { at: Date.now(), values: await read([...LEGAL_GATE_KEYS]) };
      } catch (e) {
        log("legal gates unavailable; the last known values or the environment default apply", {
          error: e instanceof Error ? e.constructor.name : "error",
        });
        cache = { at: Date.now(), values: cache?.values ?? {} };
      }
    }
    return cache.values;
  };
  const open = async (key: LegalGateKey): Promise<boolean> =>
    legalGateOpen((await values())[key], envName());
  return Object.assign(open, {
    require: async (key: LegalGateKey): Promise<void> => {
      if (await open(key)) return;
      const r = LEGAL_GATE_REFUSALS[key];
      throw refuse(r.code, r.message);
    },
    setForTest: (v: Partial<Record<LegalGateKey, string>> | null): void => {
      pinned = v;
      cache = null;
    },
  });
}
