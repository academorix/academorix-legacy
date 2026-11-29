/**
 * Purpose: `AcademySwitches`, the academy's Ops switch per device, as the server answers it: a device is on only when
 *          its switch is `true`; a missing switch is off.
 * Boundary: a type only. The app passes the server's answer as is and never computes it (root AGENTS.md rule 5).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (an Ops switch per academy per device, off by default).
 */
import type { DeviceKey } from "./device-key.type";

/** The academy's switches, by device. */
export type AcademySwitches = Readonly<Partial<Record<DeviceKey, boolean>>>;
