import { serviceOrm } from "@academorix/db";

import { db } from "../modules/settings/services/db.service";
import { ENTITIES } from "./entities/entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: ENTITIES,
});
