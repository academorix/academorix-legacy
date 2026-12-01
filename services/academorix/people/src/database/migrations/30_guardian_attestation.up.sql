-- people, step 30 (ACA-2550, Legal v2.2 T04): the guardian's 18+ and authority attestation, kept as evidence with the act it
-- was given for.
--
-- registrations.guardian_attestation   the requesting guardian's attestation (family app, public link)
-- family_invites.guardian_attestation  the invitee's attestation when they accepted a guardian invite
--
-- Both: { version, adult: true, authority: true, attestedAt, attestedBy (usr_… or null on the public link), via }
-- (`GuardianAttestationEvidence`, @academorix/domain enrollment/guardian-attestation.ts). No name, contact or free text: the row
-- it sits on already names the guardian. NULL = none given (rows before this step, the front desk, or the flag
-- `people.guardianAttestation` off and nothing sent). Written once with the row's create or the invite's acceptance, never
-- changed after. Both tables already have RLS ENABLE + FORCE with the tenant policy (migrations 1 and 5); nothing to add.
--
-- Number 30: 24 and 27-29 are taken on branches in flight (name search 24; medical notes move 27; athlete handover 28, guardian
-- login help 29). Encore skips a step numbered at or below the highest applied, so land this after those, or renumber any of
-- them still unlanded above 30 when this lands first.

ALTER TABLE registrations ADD COLUMN IF NOT EXISTS guardian_attestation jsonb NULL;
ALTER TABLE family_invites ADD COLUMN IF NOT EXISTS guardian_attestation jsonb NULL;
