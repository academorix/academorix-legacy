import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import { ENTITIES } from "./src/modules/feed/models/entities.model";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: ENTITIES,
});
