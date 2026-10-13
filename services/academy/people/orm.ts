import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import { PEOPLE_ENTITIES } from "./entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: PEOPLE_ENTITIES,
});
