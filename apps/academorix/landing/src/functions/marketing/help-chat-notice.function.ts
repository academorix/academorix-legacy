/**
 * The public help chat's notice line, `helpChat.notice` (ACA-3153): "Please don't share personal
 * details. Answered by Academorix AI, processed in the US or EU, not used to train models." The
 * owner's decision of 2 Dec 2026 records the chat's lawful basis as legitimate interest (answering
 * visitors' questions about the product) and asks for this one line above the chat, shown before
 * the first question; counsel confirms after launch.
 *
 * Like the footer's legal lines (`./legal-footer.function.ts`), it is served from code on every page
 * and in every language, never from the dataset: a Sanity `siteSettings` document written before the
 * line existed has no `notice`, and an edit in the Studio must not drop or soften it. The settings
 * loader (`../../constants/marketing/content/index.ts`) puts the snapshot's line, drafted into the
 * page's language and with the approved English where no native review is recorded (a hosting claim,
 * `LANDING_LEGAL_TEXTS.hostingClaims`), over whatever the dataset holds. Dependency-free (tested by
 * `scripts/__tests__/help-chat-notice.test.mjs`).
 */

/** The part of the help chat's copy this reads and writes. */
type NoticeCopy = { notice: string };

/**
 * `settings` with the help chat's notice line of `local` (the snapshot's settings drafted into the
 * page's language), whatever `settings` holds for it. Unchanged when `settings` has no help chat
 * (no chat is drawn then) or `local` has no line.
 */
export function withHelpChatNotice<S extends { helpChat?: NoticeCopy }>(
  settings: S,
  local: { helpChat?: NoticeCopy },
): S {
  const notice = local.helpChat?.notice;
  if (!settings.helpChat || !notice) return settings;
  return { ...settings, helpChat: { ...settings.helpChat, notice } };
}
