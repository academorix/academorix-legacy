import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import { AuditEventRow, AuditHead } from "./entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [AuditEventRow, AuditHead],
});
