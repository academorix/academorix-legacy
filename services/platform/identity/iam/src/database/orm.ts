import { serviceOrm } from "@academorix/db";

import { db } from "../infra/database";
import { CustomRoleRow, GrantRow, GrantVersion } from "./entities/entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [GrantRow, GrantVersion, CustomRoleRow],
});
