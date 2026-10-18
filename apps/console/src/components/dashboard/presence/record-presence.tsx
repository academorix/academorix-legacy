import { usePresenceRoom } from "@academorix/api/react";
import { roomId, type RoomType } from "@academorix/collaboration";

import { PresenceLiveRegion } from "./live-region";
import { PresenceAvatars } from "./presence-avatars";

/*
 * Who else has this record open (spec 047, row 2.65): joins the record's Room while mounted.
 * The owner decides admission; without read the server answers not_found and nothing shows.
 */
export function RecordPresence({
  type,
  id,
  editing = false,
  className,
}: {
  type: RoomType;
  id: string;
  editing?: boolean;
  className?: string;
}) {
  const room = roomId(type, id);
  const view = usePresenceRoom(room, { editing });
  return (
    <>
      <PresenceAvatars className={className} view={view} />
      <PresenceLiveRegion room={room} view={view} />
    </>
  );
}
