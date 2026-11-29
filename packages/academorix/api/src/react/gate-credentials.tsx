/*
 * Gate check-in credentials (row 2.42). Generated (row 14.4): the hooks come from
 * `generated/hooks/gate-credentials.ts` (`pnpm academorix gen hooks`); keys are
 * `["gateCredentials", op, params]` and a lost / revoke move refreshes every list.
 * `useAccessCredentials({ holderId }?, enabled)` lists one holder's or every credential.
 */

export {
  useAccessCredentials,
  useReportAccessCredentialLostMutation as useReportAccessCredentialLost,
  useRevokeAccessCredentialMutation as useRevokeAccessCredential,
} from "../generated/hooks/gate-credentials";
