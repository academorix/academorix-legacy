import { Service } from "encore.dev/service";

import { readOnlyGuard } from "../lib/read-only";

/**
 * files — uploads and downloads for the care services through a private Encore object-storage
 * bucket: signed upload URLs after a type / size check, a completion step that verifies the
 * object, a virus-scan hook (placeholder: marks clean) and signed download URLs for the uploader
 * and the readers the owning service granted. Nothing is ever public.
 */
export default new Service("files", { middlewares: [readOnlyGuard] });
