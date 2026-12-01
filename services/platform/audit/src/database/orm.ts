import { serviceOrm } from "@academorix/db";

import { db } from "../infra/database";
import { AuditEventRow, AuditHead } from "./entities/entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [AuditEventRow, AuditHead],
});
