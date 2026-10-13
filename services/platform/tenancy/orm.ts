import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import {
  AccountRow,
  BusinessEntityRow,
  ScopeConfigRow,
  ScopeRow,
  TenantPlanRow,
  TenantRow,
} from "./entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [AccountRow, TenantRow, BusinessEntityRow, ScopeConfigRow, ScopeRow, TenantPlanRow],
});
