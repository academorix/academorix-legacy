// Secrets of this service, declared in one place. Read one only through readAppSecret (services/lib/secrets.ts).
import { secret } from "encore.dev/config";

/** Value set by the owner (an Editor token for the dataset). Unset = the bridge answers `not_configured`. */
export const sanityOpsToken = secret("SanityOpsToken");
