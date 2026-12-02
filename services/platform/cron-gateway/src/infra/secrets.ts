// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

/**
 * The cron gateway key (ACA-3137): the value a self-hosted scheduler sends as X-Academorix-Cron-Key.
 * Set by a human, only in self-hosted environments; unset (Encore Cloud) keeps the gateway closed.
 */
export const cronGatewayKey = secret("CronGatewayKey");
