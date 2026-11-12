import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import { CustomRoleRow, GrantRow, GrantVersion } from "./entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [GrantRow, GrantVersion, CustomRoleRow],
});
