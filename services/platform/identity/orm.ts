import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import { MembershipRow, PersonRow } from "./entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [PersonRow, MembershipRow],
});
