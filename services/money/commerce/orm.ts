import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import { ENTITIES } from "./entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: ENTITIES,
});
