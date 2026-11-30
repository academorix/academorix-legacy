import { serviceOrm } from "@academorix/db";

import { db } from "../infra/database";
import { MembershipRow, PersonRow } from "./entities/entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [PersonRow, MembershipRow],
});
