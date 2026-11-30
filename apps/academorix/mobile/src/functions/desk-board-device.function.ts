import AsyncStorage from "@react-native-async-storage/async-storage";

import { DESK_BOARD_PREFIX } from "./desk-board.function";

/** Removes every stored Desk board (any academy, member or day); called from the session reset. */
export async function wipeDeskBoard(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const mine = keys.filter((k) => k.startsWith(DESK_BOARD_PREFIX));
  if (mine.length) await AsyncStorage.removeMany(mine);
}
