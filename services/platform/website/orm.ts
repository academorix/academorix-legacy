// Academorix file contract:
// Purpose: orm, part of this unit.
// Boundary: what orm declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import { ENTITIES } from "./src/modules/site_control/models/entities.model";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: ENTITIES,
});
