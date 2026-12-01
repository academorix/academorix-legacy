// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { runAnswerMediaPurge } from "../modules/answer_media/actions/answer-media-api";
import { runDeviceKeyPurge } from "../modules/device_key/actions/device-key-api";
import { runOversightFiguresJob } from "../modules/oversight/actions/figures-job";

/** Every day: a recording never outlives its authority's retention by more than a day. */
export const _oversightAnswerMediaPurge = new CronJob("oversight-answer-media-purge", {
  title: "Oversight: delete video and voice answers past their retention",
  schedule: "15 3 * * *",
  endpoint: runAnswerMediaPurge,
});

/** Every day: a device key never outlives its last usable day by more than a day. */
export const _oversightDeviceKeyPurge = new CronJob("oversight-device-key-purge", {
  title: "Oversight: delete inspectors' device keys past their last usable day",
  schedule: "45 3 * * *",
  endpoint: runDeviceKeyPurge,
});

/** Every hour: the standing figures stay within an hour of the register (the wall says when). */
export const _oversightFigures = new CronJob("oversight-figures", {
  title: "Oversight: work out every authority's figures from its register",
  every: "1h",
  endpoint: runOversightFiguresJob,
});
