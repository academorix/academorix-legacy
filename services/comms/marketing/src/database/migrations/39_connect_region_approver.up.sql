-- Connect approval, findings 48 (sites revamp wave 16). Number 39.
--
--   site_connect_requests.request_region    a coarse country NAME from the edge's country header at
--                                           the time the shop asked ("United Arab Emirates"), shown
--                                           on the approval page so an admin can tell a request they
--                                           made from one they did not. Never an address, never
--                                           finer than a country; null when the edge did not say.
--                                           Ends with the row (deleted a day after it ends).
--   site_connect_requests.show_approver_name  true only when the admin chose, on Allow, to let the
--                                           shop's side see their name; the poll answer carries the
--                                           name only then. Default false.
ALTER TABLE site_connect_requests
  ADD COLUMN request_region text NULL
    CHECK (request_region IS NULL OR length(request_region) BETWEEN 2 AND 80),
  ADD COLUMN show_approver_name boolean NOT NULL DEFAULT false;
