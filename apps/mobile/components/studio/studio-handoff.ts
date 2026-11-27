/*
 * The hand-off of a studio instruction between screens: the shared module (`@academorix/domain`,
 * studio/studio-handoff), one copy for the console and the phone. This file keeps the import path.
 */
export {
  HANDOFF_KEEP_MS,
  clearStudioHandOff,
  handOffStudioInstruction,
  peekStudioHandOff,
  studioPrefill,
} from "@academorix/domain";
