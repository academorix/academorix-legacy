import { useQuery } from "@tanstack/react-query";

import type { RegisterQuery } from "../registers";
import { useApi } from "./api-context";

/* Registers (Attendance › Registers) — read-only; the register drawer writes attendance. */

export const registerKeys = {
  list: (q: RegisterQuery) =>
    ["registers", q.from, q.to, q.teamId ?? "all", q.status ?? "all"] as const,
};

export const useAttendanceRegisters = (q: RegisterQuery) => {
  const api = useApi();
  return useQuery({
    queryKey: registerKeys.list(q),
    queryFn: () => api.attendanceRegisters(q),
    placeholderData: (prev) => prev,
  });
};
