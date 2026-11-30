/*
 * Guardian safety & compliance routes (children render over their page):
 *   /health/safeguarding/:caseId                 case drawer (lg)
 *   /health/incidents/:incidentId                incident drawer (lg)
 *   /health/incidents/:incidentId/clearance      record medical clearance (drawer flow, nested)
 *   /health/credentials/new                      add / renew a credential (drawer flow)
 *   /health/emergency/new                        emergency alert composer (focus flow)
 *   /health/emergency/:broadcastId               live roll-call drawer (lg)
 * Pages: SafeguardingView, IncidentsView, CredentialsView, ConsentReportView,
 * AccessLogView, EmergencyView; settings: SafeguardingSettingsPage.
 */
export {
  AccessLogView,
  ConsentReportView,
  CredentialCreateRoute,
  CredentialsView,
  EmergencyCreateRoute,
  EmergencyRollCallRoute,
  EmergencyView,
  IncidentDetailRoute,
  IncidentsView,
  RtpClearanceRoute,
  SafeguardingCaseRoute,
  SafeguardingSettingsPage,
  SafeguardingView,
} from "@/components/dashboard/safety";
