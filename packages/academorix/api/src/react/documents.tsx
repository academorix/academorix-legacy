/*
 * Documents & e-signature hooks. Reads sit under "documents"; a write refreshes documents
 * plus M2's athlete reads (a record's state changed), the approvals inbox and the audit log.
 *
 * Generated (F15): the queue, my documents and signature request reads and the nine writes come
 * from `generated/hooks/documents.ts` (`pnpm gen:hooks`); the two template reads and
 * `documentsKeys` moved unchanged to `custom/documents.tsx`. This file keeps the names screens
 * import.
 */

export {
  useAttachDocumentFileMutation as useAttachDocumentFile,
  useCancelSignatureRequestMutation as useCancelSignatureRequest,
  useDeclineSignatureMutation as useDeclineSignature,
  useDocumentQueue,
  useMyDocuments,
  useRejectDocumentMutation as useRejectDocument,
  useReplaceDocumentMutation as useReplaceDocument,
  useRunExpiryRemindersMutation as useRunExpiryReminders,
  useSaveDocumentTemplateMutation as useSaveDocumentTemplate,
  useSendForSignatureMutation as useSendForSignature,
  useSignDocumentMutation as useSignDocument,
  useSignatureRequest,
  useSignatureRequests,
} from "../generated/hooks/documents";
export * from "./custom/documents";
