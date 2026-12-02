import { serviceOrm } from "@academorix/db";

import { db } from "../infra/database";
import { ENTITIES } from "./entities/entities";
import { SKILL_ENTITIES } from "../modules/skills_challenges/functions/skills-entities.function";

export const getOrm = serviceOrm({
  connectionString: () => db.connectionString,
  entities: [...ENTITIES, ...SKILL_ENTITIES],
});
