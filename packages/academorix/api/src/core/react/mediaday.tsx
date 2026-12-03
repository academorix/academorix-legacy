import { endpointKeys } from "../generated/query-keys";

/*
 * Media day portraits (ACA-867; services/showcase/mediaday, module flag `mediaday`, off until the
 * privacy assessment is signed): the staff's list of portrait jobs, one job, a request and a cancel.
 *
 *   usePortraits / useInfinitePortraits   the jobs, newest first (athlete / status filters, paged by cursor)
 *   usePortrait                           one job
 *   useRequestPortrait                    queue one portrait (one live job per athlete)
 *   useCancelPortrait                     cancel a job that is still queued
 *
 * All four are generated (`generated/hooks/mediaday.ts`; resource "mediaday" in services/endpoints.json,
 * the "mediaday" domain of hooks.config.json). Every key sits under "mediaday"; a write adds its
 * idempotency key and refreshes the whole root. Nothing here decides who may request or cancel: the
 * server answers (`mediaday_missing_permission`, `mediaday_module_off`, `mediaday_job_already_live`,
 * `mediaday_job_not_cancellable`, ...) and the screen shows the `ApiError` message.
 */

export const mediadayKeys = {
  all: ["mediaday"] as const,
  portrait: (id: string) => endpointKeys.mediaday.portrait(id),
  portraits: (query: object = {}) => endpointKeys.mediaday.portraits(query),
};

export {
  useCancelPortraitMutation as useCancelPortrait,
  useInfinitePortraits,
  usePortrait,
  usePortraits,
  useRequestPortraitMutation as useRequestPortrait,
} from "../generated/hooks/mediaday";
