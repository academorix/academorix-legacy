import { Service } from "encore.dev/service";

import { readOnlyGuard } from "../lib/read-only";

/**
 * competition — competitions (league, cup, gala, tournament), generated fixtures, results
 * validated by the sport's rules, standings with the sport's points and tie-breakers, gala
 * times → personal bests (through development). Our fixtures become schedule match events
 * through the `fixture-changed` event (scheduling owns the event).
 */
export default new Service("competition", { middlewares: [readOnlyGuard] });
