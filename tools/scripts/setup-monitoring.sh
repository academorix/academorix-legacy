#!/usr/bin/env bash
# setup-monitoring.sh — Setup monitoring for production deployment
# Run this after production deployment to configure monitoring

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo "========================================="
echo "Production Monitoring Setup"
echo "========================================="
echo

# =============================================================================
# 1. Sentry (Error Tracking)
# =============================================================================

echo -e "${BLUE}=== Sentry Setup ===${NC}"
echo
echo "1. Create Sentry account: https://sentry.io"
echo "2. Create new project for each service:"
echo "   - academorix-web (Landing)"
echo "   - academorix-console (Admin Console)"
echo "   - academorix-mobile (Mobile App)"
echo "   - academorix-backend (Encore)"
echo
echo "3. Get DSN for each project (public, not a secret)"
echo "   Example: https://abc123@o123456.ingest.sentry.io/1234567"
echo
echo "4. Set environment variables:"
echo "   Web: NEXT_PUBLIC_SENTRY_DSN=web-dsn"
echo "   Console: VITE_SENTRY_DSN=console-dsn"
echo "   Mobile: EXPO_PUBLIC_SENTRY_DSN=mobile-dsn"
echo
echo "5. Configure source maps (automatic in Encore, manual for Workers):"
echo "   wrangler deploy --upload-source-maps"
echo
echo "6. Set up alerts (Slack/Email):"
echo "   Sentry > Project > Settings > Alerts"
echo

# =============================================================================
# 2. Cloudflare Analytics (Workers)
# =============================================================================

echo -e "${BLUE}=== Cloudflare Analytics ===${NC}"
echo
echo "Cloudflare Workers includes built-in analytics:"
echo
echo "1. View analytics:"
echo "   Dashboard: https://dash.cloudflare.com > Workers & Pages > [worker] > Metrics"
echo
echo "2. Enable Logs (requires paid plan):"
echo "   wrangler tail --format pretty"
echo
echo "3. Key metrics to monitor:"
echo "   - Request count"
echo "   - Error rate (target <0.1%)"
echo "   - Worker CPU time"
echo "   - Bandwidth"
echo

# =============================================================================
# 3. Encore Monitoring (Backend)
# =============================================================================

echo -e "${BLUE}=== Encore Monitoring ===${NC}"
echo
echo "Encore provides built-in observability:"
echo
echo "1. Dashboard: https://encore.dev/dashboard"
echo "2. Navigate to your app > Environment > Metrics"
echo
echo "3. Key metrics:"
echo "   - Request latency (P50, P95, P99)"
echo "   - Error rate"
echo "   - Throughput (requests/sec)"
echo "   - Database query performance"
echo
echo "4. Trace individual requests:"
echo "   Dashboard > Traces > [select trace]"
echo
echo "5. Set up alerts:"
echo "   Encore > Settings > Integrations > Slack/PagerDuty"
echo

# =============================================================================
# 4. PostHog (Product Analytics)
# =============================================================================

echo -e "${BLUE}=== PostHog Analytics ===${NC}"
echo
echo "Already configured in the app. Verify setup:"
echo
echo "1. Login to PostHog: https://eu.posthog.com"
echo "2. Verify events are being captured"
echo "3. Create dashboards for key metrics:"
echo "   - User signups"
echo "   - Login success rate"
echo "   - Feature usage"
echo
echo "4. Set up insights:"
echo "   PostHog > Insights > New insight"
echo

# =============================================================================
# 5. Uptime Monitoring
# =============================================================================

echo -e "${BLUE}=== Uptime Monitoring ===${NC}"
echo
echo "Recommended services (pick one):"
echo "  - Pingdom: https://www.pingdom.com"
echo "  - UptimeRobot: https://uptimerobot.com"
echo "  - Better Stack: https://betterstack.com"
echo
echo "Endpoints to monitor:"
echo "  1. Landing: https://academorix.com (HTTP GET, expect 200)"
echo "  2. Console: https://console.academorix.com (HTTP GET, expect 200)"
echo "  3. Backend: https://api.academorix.com/health (HTTP GET, expect 200)"
echo "  4. Sanity: https://academorix.sanity.studio (HTTP GET, expect 200)"
echo
echo "Configure alerts:"
echo "  - Email alerts (immediate)"
echo "  - SMS alerts (for outages >5 min)"
echo "  - Slack integration"
echo

# =============================================================================
# 6. Stripe Monitoring
# =============================================================================

echo -e "${BLUE}=== Stripe Monitoring ===${NC}"
echo
echo "Monitor payment health:"
echo
echo "1. Stripe Dashboard: https://dashboard.stripe.com"
echo "2. Monitor metrics:"
echo "   - Payment success rate"
echo "   - Failed payments"
echo "   - Refund rate"
echo
echo "3. Configure webhooks logging:"
echo "   Stripe Dashboard > Developers > Webhooks > [endpoint] > Logs"
echo
echo "4. Set up alerts:"
echo "   Stripe Dashboard > Settings > Notifications"
echo

# =============================================================================
# 7. Email Deliverability
# =============================================================================

echo -e "${BLUE}=== Email Monitoring (Resend) ===${NC}"
echo
echo "Monitor email delivery:"
echo
echo "1. Resend Dashboard: https://resend.com/emails"
echo "2. Monitor metrics:"
echo "   - Delivery rate (target >98%)"
echo "   - Bounce rate"
echo "   - Open rate"
echo
echo "3. Set up domain authentication:"
echo "   Resend Dashboard > Domains > [domain] > DNS Records"
echo
echo "4. Configure webhook for email events:"
echo "   Resend Dashboard > Webhooks"
echo

# =============================================================================
# 8. Mobile App Monitoring
# =============================================================================

echo -e "${BLUE}=== Mobile App Monitoring ===${NC}"
echo
echo "Monitor app health:"
echo
echo "1. App Store Connect:"
echo "   - Crash reports"
echo "   - User reviews"
echo "   - Download metrics"
echo
echo "2. Google Play Console:"
echo "   - Crash reports (ANRs + crashes)"
echo "   - Pre-launch reports"
echo "   - User reviews"
echo
echo "3. EAS Update monitoring:"
echo "   https://expo.dev > [app] > Updates"
echo "   - Update adoption rate"
echo "   - Rollback if issues detected"
echo

# =============================================================================
# 9. Log Aggregation
# =============================================================================

echo -e "${BLUE}=== Log Aggregation ===${NC}"
echo
echo "For advanced debuging, aggregate logs:"
echo
echo "Option 1: Cloudflare Logs (Workers)"
echo "  Requires paid plan"
echo "  Export to S3/BigQuery"
echo
echo "Option 2: Encore Logs"
echo "  Built-in, available in dashboard"
echo "  Retention: 30 days"
echo
echo "Option 3: Third-party (recommended for production)"
echo "  - Logtail (https://betterstack.com/logtail)"
echo "  - Datadog (https://www.datadoghq.com)"
echo "  - Papertrail (https://www.papertrail.com)"
echo

# =============================================================================
# 10. Status Page (Optional)
# =============================================================================

echo -e "${BLUE}=== Status Page ===${NC}"
echo
echo "Create a public status page:"
echo
echo "Recommended services:"
echo "  - Statuspal (https://statuspal.io)"
echo "  - Statuspage (https://www.atlassian.com/software/statuspage)"
echo "  - Instatus (https://instatus.com)"
echo
echo "Status page URL: https://status.academorix.com"
echo
echo "Link from your main site footer."
echo

# =============================================================================
# Summary
# =============================================================================

echo
echo "========================================="
echo "Setup Checklist"
echo "========================================="
echo
echo "Required (Launch Day):"
echo "  [ ] Sentry projects created"
echo "  [ ] PostHog verified working"
echo "  [ ] Uptime monitoring configured"
echo "  [ ] Cloudflare analytics reviewed"
echo "  [ ] Encore dashboard checked"
echo
echo "Recommended (Week 1):"
echo "  [ ] Stripe dashboard monitored"
echo "  [ ] Email deliverability checked"
echo "  [ ] App Store metrics reviewed"
echo "  [ ] Status page created"
echo
echo "Optional (Later):"
echo "  [ ] Log aggregation set up"
echo "  [ ] Advanced alerting configured"
echo "  [ ] Custom dashboards created"
echo
echo -e "${GREEN}Monitoring setup guide complete!${NC}"
