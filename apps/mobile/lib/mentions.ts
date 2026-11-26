/*
 * The @mention rules for the message composer: the shared module (`@academorix/domain`,
 * messaging/mentions), one copy for the console and the phone. This file keeps the import path.
 */
export {
  activeMention,
  applyMention,
  collectMentions,
  type ActiveMention,
  type MentionMember,
} from "@academorix/domain";
