/*
 * The console's Impersonation Session (spec 046) lives in `@academorix/api/http/web` since ACA-2653 R1,
 * so the Venue app reads the same credential. This file keeps the console's import path.
 */
export {
  SUPPORT_SESSION_AT_LOAD,
  beginSupportSession,
  dropSupportToken,
  endSupportSession,
  isSupportEndedError,
  isSupportFinancialError,
  readSupportToken,
  takeSupportEndedNotice,
} from "@academorix/api/http/web";
