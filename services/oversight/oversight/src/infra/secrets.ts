// Secrets of this service, declared in one place. Read one only through readAppSecret (services/platform/service-kit/secrets.ts).
import { secret } from "encore.dev/config";

export const oversightDeviceKeyEncryptionKey = secret("OversightDeviceKeyEncryptionKey");

export const esriApiKey = secret("EsriApiKey");
