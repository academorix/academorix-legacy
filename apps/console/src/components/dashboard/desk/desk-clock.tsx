import { useEffect, useState } from "react";

import { formatTime } from "../format";

/** The desk's wall clock (minute resolution, the member's locale and time format). */
export function DeskClock({ className }: { className?: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <time className={className} dateTime={now.toISOString()}>
      {formatTime(now.toISOString())}
    </time>
  );
}
