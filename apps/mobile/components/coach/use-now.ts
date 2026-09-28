import { useEffect, useState } from "react";

/** Current time, re-rendering every `intervalMs` so countdowns stay fresh. */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Attendance opens 30 minutes before the start (the server enforces it; this only shapes the UI). */
export function attendanceOpen(startsAt: string, now: Date): boolean {
  return new Date(startsAt).getTime() - 30 * 60_000 <= now.getTime();
}
