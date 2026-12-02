import { serviceOrm } from "@academorix/db";

import { db } from "../infra/database";
import { ENTITIES } from "./entities/entities";

/**
 * Connections per instance. The dispatch lanes (ACA-2242) send several deliveries at once, each in
 * its own short transaction, and a send can need one more connection while it holds its own (the
 * preview's recorded inbox, the "SMS provider paused" notice): `SEND_SLOTS` in core.ts is half of
 * this, so a send waiting for a second connection always finds one.
 */
export const ORM_POOL_MAX = 20;

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: ENTITIES,
  poolMax: ORM_POOL_MAX,
});
