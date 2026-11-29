import { useIdempotentWrite } from "./idempotent-write";

/*
 * The inspection handshake's academy side (ACA-859; the presence proof: ACA-1975, ACA-2486): the
 * person on duty confirms the inspector's code, optionally with their bound phone's presence proof.
 * Hand-written: the server dedupes a repeat confirmation itself and takes no Idempotency-Key, so the
 * endpoint registry (which requires one for a generated mutation) does not list it. The write adds a
 * key for the shared path and refreshes the workforce presence reads (the proof is spent) and the
 * audit trail.
 */
export const useConfirmInspectionHandshake = () =>
  useIdempotentWrite("confirmInspectionHandshake", {
    roots: ["workforcePresence", "audit"],
  });
