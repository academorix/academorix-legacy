/**
 * Registers the console-page fixture modules (regions, rosters, trials, private sessions,
 * registers, memberships) in one place, so the fixture client wires them with one call.
 */
import type { PageModuleContext } from "./page-access";
import { membershipsModule } from "./memberships";
import { privateSessionsModule } from "./private-sessions";
import { regionsModule } from "./regions";
import { registersModule } from "./registers";
import { rostersModule } from "./rosters";
import { staffModule } from "./staff";
import { trialsModule } from "./trials";

export function consolePagesModule(ctx: PageModuleContext) {
  return {
    methods: {
      ...regionsModule(ctx).methods,
      ...rostersModule(ctx).methods,
      ...trialsModule(ctx).methods,
      ...privateSessionsModule(ctx).methods,
      ...registersModule(ctx).methods,
      ...membershipsModule(ctx).methods,
      ...staffModule(ctx).methods,
    },
  };
}
