import { coded } from "../../lib/errors";
import type { TrinketRow } from "./entities";
import type { TrinketWire } from "./wire";

export function checkId(id: string): void {
  if (!id.startsWith("trk_"))
    throw coded.invalidArgument("trinkets_not_trinket_id", "not a trinket id");
}

export const rootOf = (paths: readonly string[]): string => paths[0]?.split(".")[0] ?? "academy";

export const trinketWire = (
  r: TrinketRow & { id: string; name: string; kind: string },
): TrinketWire => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
});

export async function drawerLimit(_tenantId: string): Promise<number> {
  return 50;
}

export async function announceShipped(_trinketId: string): Promise<void> {}
