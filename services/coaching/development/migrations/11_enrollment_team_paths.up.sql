-- An enrollment sits on its team's scope node. The athlete-registered handler used to write the
-- athlete's branch path instead, so a team-scoped coach could not see the athlete: put every
-- enrollment back on its team's path.
SELECT set_config('app.bypass_rls', 'on', false);
UPDATE dev_enrollments e
   SET scope_path = t.scope_path
  FROM dev_teams t
 WHERE t.id = e.team_id
   AND t.tenant_id = e.tenant_id
   AND e.scope_path <> t.scope_path;
SELECT set_config('app.bypass_rls', '', false);
