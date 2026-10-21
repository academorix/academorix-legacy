import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import {
  AccountMemberRow,
  AccountRow,
  BusinessEntityRow,
  ScopeConfigRow,
  ScopeRow,
  TenantPlanRow,
  TenantRow,
} from "./entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [
    AccountRow,
    AccountMemberRow,
    TenantRow,
    BusinessEntityRow,
    ScopeConfigRow,
    ScopeRow,
    TenantPlanRow,
  ],
});
