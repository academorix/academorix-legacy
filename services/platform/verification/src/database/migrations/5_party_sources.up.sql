-- verification KYB registry / document party sources (backlog 17.4): the provider's KYB result names
-- the entity's directors, officers, shareholders, UBOs and authorized representatives. A person the
-- provider names who is not (yet) an academy member has no subject user: the row keeps only the
-- role and an opaque person_ref (keyed hash of the provider's person identity, never a name, DOB,
-- address or ownership share). An owner / admin links the row to a member (invite first when the
-- person is outside the academy); linking opens the person's own KYC case. Required rows without a
-- subject user keep the business case waiting (aggregateKyb counts them as not yet verified).
ALTER TABLE verification_parties ALTER COLUMN subject_user_id DROP NOT NULL;
ALTER TABLE verification_parties ADD COLUMN person_ref text NULL;
ALTER TABLE verification_parties ADD CONSTRAINT verification_parties_subject_chk
  CHECK (subject_user_id IS NOT NULL OR person_ref IS NOT NULL);
ALTER TABLE verification_parties ADD CONSTRAINT verification_parties_ref_chk
  CHECK (source = 'declared' OR person_ref IS NOT NULL);
CREATE UNIQUE INDEX verification_parties_person_ref_uq
  ON verification_parties (case_id, person_ref, role) WHERE person_ref IS NOT NULL;
