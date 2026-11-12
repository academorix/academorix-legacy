import { serviceOrm } from "@academorix/db";

import { db } from "./db";
import { ENTITIES } from "./entities";
import { SKILL_ENTITIES } from "./skills-entities";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [...ENTITIES, ...SKILL_ENTITIES],
});
