// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/** Better Stack heartbeat URL of the messaging-retention cron (production only; unset = no ping). Kept on one line: the secrets manifest, runway and sync scanners find a secret declaration only when its call fits on one line. */
export const messagingRetentionHeartbeat = secret("BetterStackHeartbeatMessagingRetention");
