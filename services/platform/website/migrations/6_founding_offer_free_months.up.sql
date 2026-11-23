-- ACA-2135 (owner "founding yes", 23 Nov 2026): the founding offer is no longer a price. It is
-- {months} months free on {plan} for up to {places} founding academies, by invitation, then the list
-- price with notice before the first charge; the terms are Ops-global settings. The seeded founding
-- announcement bar (migration 2) still sold "{plan} at {price} a month for {months} months": its
-- English copy is replaced, only while it is the untouched seed (an operator's own edit is kept).
-- Still a draft: going live stays an owner step.
UPDATE website_promotions
   SET copy = '{"en":{"tag":"Founding","text":"Founding academies: {months} months free on {plan}, by invitation. {placesLeft} places left.","linkLabel":"See the offer","dismissLabel":"Dismiss the founding academies announcement","ariaLabel":"Announcement"}}',
       updated_at = now()
 WHERE key = 'founding_announcement'
   AND copy->'en'->>'text' = 'Founding academies: {plan} at {price} a month for {months} months, by invitation. {placesLeft} places left.';
