/*
 * Document scans (row 12.13): submit an upload, poll while it is read, review and confirm.
 * Identity scans carry personal data, so a scan is never kept once its sheet closes (the
 * registry marks the read `specialCategory`: gcTime 0, never persisted).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/ocr.ts` (`pnpm academorix gen hooks`); this file
 * keeps the names screens import. `useOcrJob(id)` polls every 2 s while the scan is queued or
 * being read; pass null until there is a job.
 */

export {
  useConfirmOcrJobMutation as useConfirmOcrJob,
  useDiscardOcrJobMutation as useDiscardOcrJob,
  useEditOcrFieldMutation as useEditOcrField,
  useOcrJob,
  useRetryOcrJobMutation as useRetryOcrJob,
  useSubmitOcrJobMutation as useSubmitOcrJob,
} from "../generated/hooks/ocr";
