import { serviceOrm } from "@academorix/db";

import { db } from "../infra/database";
import { PEOPLE_ENTITIES } from "./entities/entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: PEOPLE_ENTITIES,
});
