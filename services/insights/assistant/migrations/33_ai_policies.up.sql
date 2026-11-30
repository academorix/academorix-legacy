-- The academy's AI policy and an organization's ceiling (ACA-2744; policy/, flag ai.policies,
-- threat model SL / CN / EX).
--
-- assistant_ai_policies: one row per academy whose owner or admin saved a policy: which channels
-- may carry the Assistant (MCP, WhatsApp, Telegram, email, Apple Messages), which roles may connect,
-- which generated tools are on by role, the approval mode, the morning brief and how long chat
-- transcripts are kept (7 to 90 days). No row = the default policy. `version` counts saves (a
-- stale save is refused); `updated_by` is the member who saved it. No personal data beyond that id:
-- channel and role words, tool names and numbers. Every change is in the audit log (who, when,
-- before and after). Deleted with the academy (tenant erasure); `updated_by` is cleared when the
-- member is erased.
--
-- assistant_ai_policy_ceilings: GLOBAL by design (an organization spans academies, so the row has
-- no tenant): one row per organization (account) whose owner or an admin reaching every academy
-- saved a ceiling. Access is code-enforced: read only for an academy of that organization (the
-- academy comes from the session, the organization from tenancy), written only through the
-- organization guard (`org:manage_ai_policy`) with a fresh second factor. Same contents rule as
-- above; audited in every academy of the organization.
--
-- Number 33 (27 on w7, then 30 after the w6 merge).
-- Encore skips a number at or below the applied one (migration-order gate). The w4 recut lands
-- first with 17, 18, 21, 23, 24 and 28_ai_client_block_origins (ACA-2895), so every w6 / w7
-- assistant migration sits above 28 (ACA-2736 land recut, CTO 30 Nov): 29 approval sets,
-- 30 morning brief, 31 turn channel, 32 channel link routes, 33 ai policies.

CREATE TABLE assistant_ai_policies (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  policy      jsonb NOT NULL,                   -- AiPolicy (@academorix/domain ai-policy.ts), validated on save
  version     integer NOT NULL,                 -- 1 on the first save, +1 on each save
  updated_by  uuid NULL,                        -- usr_… (the owner or admin who saved it)
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  CONSTRAINT assistant_ai_policies_version_chk CHECK (version >= 1),
  CONSTRAINT assistant_ai_policies_policy_chk CHECK (jsonb_typeof(policy) = 'object')
);
CREATE UNIQUE INDEX assistant_ai_policies_uidx ON assistant_ai_policies (tenant_id);

-- assistant_ai_policies: RLS (tenantTableSql)
CREATE INDEX IF NOT EXISTS assistant_ai_policies_tenant_idx ON assistant_ai_policies (tenant_id);
ALTER TABLE assistant_ai_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE assistant_ai_policies FORCE ROW LEVEL SECURITY;
CREATE POLICY assistant_ai_policies_tenant_isolation ON assistant_ai_policies
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY assistant_ai_policies_migration_bypass ON assistant_ai_policies
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');

CREATE TABLE assistant_ai_policy_ceilings (
  account_id  uuid PRIMARY KEY,                 -- acc_… (the organization)
  ceiling     jsonb NOT NULL,                   -- AiPolicyCeiling, validated on save
  version     integer NOT NULL,
  updated_by  uuid NULL,                        -- usr_… (the organization owner or admin)
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL,
  CONSTRAINT assistant_ai_policy_ceilings_version_chk CHECK (version >= 1),
  CONSTRAINT assistant_ai_policy_ceilings_ceiling_chk CHECK (jsonb_typeof(ceiling) = 'object')
);
