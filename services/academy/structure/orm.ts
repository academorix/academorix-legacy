import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import {
  OrganizationRow,
  BranchRow,
  RegionRow,
  TeamProfileRow,
  CustomAttributeRow,
} from "./entities";

const entities = [OrganizationRow, BranchRow, RegionRow, TeamProfileRow, CustomAttributeRow];

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities,
});
