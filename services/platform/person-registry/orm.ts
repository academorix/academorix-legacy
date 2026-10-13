import { serviceOrm } from "@academorix/db";

import { db } from "./db";

/*
 * The registry has no tenant-owned tables, so it has no entities: every query is plain SQL
 * through `withGlobal` (see registry.ts). The ORM is only the connection + transaction wrapper.
 */
export const getOrm = serviceOrm({ connectionString: () => db.connectionString, entities: [] });
