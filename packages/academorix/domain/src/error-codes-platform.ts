/*
 * Stable error codes: platform services (services/platform/**) and the shared guards in services/lib
 * (backlog K1). Spread into ERROR_CODES (error-codes.ts). Codes are never renamed once a client
 * reads them. Each starts with its service. A code that ends in a bare kind (for example
 * `tenancy_invalid_argument`) covers a refusal whose wording comes from a domain rule at run time.
 * First generated from the refusal's English wording; the message itself is unchanged.
 */
export const PLATFORM_ERROR_CODES = [
  // shared guards (services/lib)
  "operator_not_in_session",
  "support_session_financial_refused",
  "staff_not_cleared",
  "seed_not_available",
  "seed_review_purge_only",
  // activity
  "activity_at_most_1000_ids",
  "activity_at_most_100_records",
  "activity_attach_at_most_5_files",
  "activity_board_comments_take_no_attachments",
  "activity_comment_not_found",
  "activity_id_is_not_of_that_record",
  "activity_invalid_cursor",
  "activity_keep_comment_under_characters",
  "activity_mention_at_most_people",
  "activity_missing_permission_console_workspace",
  "activity_not_display_id",
  "activity_not_record_id",
  "activity_only_author_can_edit_comment",
  "activity_only_author_or_admin_can_delete",
  "activity_only_board_comments_take_pin",
  "activity_pin_first_comment",
  "activity_pin_first_comment_not_reply",
  "activity_pin_is_off_board",
  "activity_pinned_element_id_is_invalid",
  "activity_qr_code_not_found",
  "activity_qr_code_not_recognised",
  "activity_record_not_found",
  "activity_reply_to_first_comment",
  "activity_resolve_first_comment",
  "activity_since_and_mid_must_be_iso",
  "activity_surface_must_be_mobile_console",
  "activity_this_comment_was_deleted",
  "activity_unknown_action",
  "activity_unknown_reaction",
  "activity_unknown_record_type",
  "activity_upload_file_for_this_activity",
  "activity_write_comment_first",
] as const;
