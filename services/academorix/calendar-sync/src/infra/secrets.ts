// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

export const googleCalendarClientSecret = secret("GoogleCalendarClientSecret");

export const microsoftCalendarClientSecret = secret("MicrosoftCalendarClientSecret");

export const calendarTokenEncryptionKey = secret("CalendarTokenEncryptionKey");

/*
 * Proof for the client IP our own Workers forward (`platform/service-kit/rate-limit.ts`): value set by a human,
 * read only through `readAppSecret`; unset = no forwarded IP is trusted.
 */
export const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
