import { Announcer, type RoomView } from "@academorix/collaboration";
import { useEffect, useRef, useState } from "react";

/*
 * Screen-reader announcements for joins and leaves (spec 047, 6.1): a polite live region, at
 * most one announcement per Room per 10 s whatever the event rate (Property 10).
 */
export function PresenceLiveRegion({ room, view }: { room: string; view: RoomView }) {
  const announcer = useRef(new Announcer());
  const [text, setText] = useState("");
  const ev = view.lastEvent;
  useEffect(() => {
    if (!ev || !ev.name) return;
    if (!announcer.current.allow(room, Date.now())) return;
    setText(`${ev.name} ${ev.kind === "joined" ? "joined" : "left"}`);
  }, [room, ev]);
  return (
    <span aria-live="polite" className="sr-only" role="status">
      {text}
    </span>
  );
}
