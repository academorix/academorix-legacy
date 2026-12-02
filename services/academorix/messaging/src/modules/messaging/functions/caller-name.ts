import { identity } from "~encore/clients";

import { callerNameVia } from "../../../../../../platform/service-kit/caller-name";

/*
 * This service's name helpers (lib/caller-name.ts): AuthData carries ids only (ACA-2952 trace leak
 * lane 1), so the caller's display name is fetched per request from identity's internal
 * `callerNames`. The call lives in this file because Encore attributes a `~encore/clients` call to
 * the service whose file makes it.
 */
export const { callerName, operatorName, actorNames, namesOf } = callerNameVia((req) =>
  identity.callerNames(req),
);
