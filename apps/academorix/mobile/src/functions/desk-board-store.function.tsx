import type { ReceptionBoard } from "@academorix/api";
import { useReceptionBoard } from "@academorix/api/react";
import { toIsoDate } from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";

import { boardForDevice, deskBoardKey, parseStoredBoard } from "./desk-board.function";
import { useSession } from "../components/session/session";

/*
 * Today's Desk board on the device (spec 054 OD-3): keyed by academy + member + date so a desk
 * that loses signal still shows the last board it saw. Wiped by `resetPerUserState`
 * (src/functions/session-reset.function.ts) through `wipeDeskBoard` (src/functions/desk-board-device.function.ts).
 */

/** The live board, falling back to today's stored one while the server can't be reached. */
export function useDeskBoard(enabled: boolean) {
  const query = useReceptionBoard(undefined, enabled);
  const { tenant } = useTenant();
  const { me } = useSession();
  const [stored, setStored] = useState<ReceptionBoard | null>(null);
  const tenantId = tenant?.id;
  const userId = me?.user.id;
  // oxlint-disable-next-line react/purity -- today's date is read each render on purpose, so the stored board rolls over at midnight
  const date = toIsoDate(new Date());

  useEffect(() => {
    if (!tenantId || !userId) return;
    let live = true;
    void AsyncStorage.getItem(deskBoardKey(tenantId, userId, date))
      .then((raw) => live && setStored(parseStoredBoard(raw, date)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [tenantId, userId, date]);

  useEffect(() => {
    if (!query.data || !tenantId || !userId) return;
    void AsyncStorage.setItem(
      deskBoardKey(tenantId, userId, date),
      JSON.stringify(boardForDevice(query.data)),
    ).catch(() => undefined);
  }, [query.data, tenantId, userId, date]);

  return {
    query,
    board: query.data ?? stored,
    /** Showing the stored board because the live one isn't available. */
    fromDevice: !query.data && !!stored,
  };
}
