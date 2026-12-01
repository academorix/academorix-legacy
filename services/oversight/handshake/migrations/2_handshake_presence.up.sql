-- The confirming person's presence proof (ACA-1975, CTO decision 26 Nov; workforce design note
-- services/workforce/workforce/src/modules/workforce/functions/docs/presence-proof.md).
--
-- When the academy's person confirms an inspector's code in their own app they may send the presence proof
-- their bound phone just made (a signed one-time challenge, released by the phone's own Face ID or fingerprint
-- check) or a manager's manual entry for them. The confirm step spends it through the workforce contract
-- (`usePresenceProof`) and keeps what the inspector is shown: how (device / manual), the yes / no and the time,
-- with the proof's id and the bound phone's id for the record. Never a signature, a key or anything biometric.
-- Only an academy-app confirmation can carry one; the public page never does.

ALTER TABLE inspection_handshakes
  ADD COLUMN presence_proof_id  text NULL,          -- wpp_… of the workforce proof spent by this confirmation
  ADD COLUMN presence_method    text NULL,
  ADD COLUMN presence_verified  boolean NULL,
  ADD COLUMN presence_device_id text NULL,          -- wdv_… of the bound phone; null for a manual entry
  ADD COLUMN presence_at        timestamptz NULL;   -- when the workforce service recorded the proof

ALTER TABLE inspection_handshakes
  ADD CONSTRAINT inspection_handshakes_presence_method_chk
    CHECK (presence_method IS NULL OR presence_method IN ('device', 'manual')),
  ADD CONSTRAINT inspection_handshakes_presence_chk CHECK (
    (presence_proof_id IS NULL AND presence_method IS NULL AND presence_verified IS NULL
      AND presence_device_id IS NULL AND presence_at IS NULL)
    OR (presence_proof_id IS NOT NULL AND presence_method IS NOT NULL AND presence_verified IS NOT NULL
      AND presence_at IS NOT NULL
      AND (presence_method = 'device' OR (presence_verified = false AND presence_device_id IS NULL)))
  ),
  ADD CONSTRAINT inspection_handshakes_presence_via_chk
    CHECK (presence_proof_id IS NULL OR confirmed_via = 'academy_app');
