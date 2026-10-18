import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import {
  OrganizationRow,
  BranchRow,
  RegionRow,
  TeamProfileRow,
} from "./entities";

const entities = [
  OrganizationRow,
  BranchRow,
  RegionRow,
  TeamProfileRow,
];

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities,
});
