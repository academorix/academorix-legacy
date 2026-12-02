import { serviceOrm } from "@academorix/db";

import { db } from "../infra/database";

/** Raw SQL only (the carved code was raw SQL in tenancy); no entities. */
export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [],
});
