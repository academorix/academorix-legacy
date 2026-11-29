// Secrets of this service, declared in one place. Read one only through readAppSecret (services/lib/secrets.ts).
import { secret } from "encore.dev/config";

export const googleCalendarClientSecret = secret("GoogleCalendarClientSecret");

export const microsoftCalendarClientSecret = secret("MicrosoftCalendarClientSecret");

export const calendarTokenEncryptionKey = secret("CalendarTokenEncryptionKey");
