-- ACA-2586: the review items an academy owes moved into the one requirements register (the verification
-- service). `requirements-adopt.ts` hands each academy's `requirement_items` and `requirement_reviews` to the
-- register, then removes its copy once the register has accounted for every item. The trail
-- (`requirement_reviews`) is append-only: its guard now also lets a row go when the adoption says so, inside
-- its own transaction (`app.requirement_adopted`). An edit is still refused, and so is a delete from
-- anywhere else; academy erasure (`app.erasing`) works as before.

CREATE OR REPLACE FUNCTION requirement_reviews_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND (current_setting('app.erasing', true) = 'on'
          OR current_setting('app.requirement_adopted', true) = 'on') THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'requirement_reviews is append-only';
END $$;
