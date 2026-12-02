import { serviceOrm } from "@academorix/db";

import { db } from "../infra/database";
import { ENTITIES } from "./entities/entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: ENTITIES,
});
