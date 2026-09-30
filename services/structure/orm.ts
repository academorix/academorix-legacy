import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import {
  OrganizationRow,
  BranchRow,
  RegionRow,
  SeasonRow,
  RegistrationWindowRow,
  AgeRuleRow,
  TeamProfileRow,
} from "./entities";

const entities = [
  OrganizationRow,
  BranchRow,
  RegionRow,
  SeasonRow,
  RegistrationWindowRow,
  AgeRuleRow,
  TeamProfileRow,
];

export const getOrm = () =>
  serviceOrm({
    connectionString: () => db.connectionString,
    entities,
  });
