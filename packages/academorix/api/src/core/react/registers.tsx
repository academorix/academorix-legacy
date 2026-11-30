import { endpointKeys } from "../generated/query-keys";
import type { RegisterQuery } from "../academy/registers";

/*
 * Registers (Attendance › Registers) — read-only; the register drawer writes attendance.
 *
 * Generated (row 14.4): `useAttendanceRegisters` comes from `generated/hooks/registers.ts`
 * (`pnpm academorix gen hooks`) and keeps the last result on screen while the range changes. The client's
 * `attendanceRegisters` joins the events of the range with `GET /attendance/registers`.
 */

export { useAttendanceRegisters } from "../generated/hooks/registers";

export const registerKeys = {
  list: (q: RegisterQuery) => endpointKeys.registers.attendanceRegisters(q),
};
