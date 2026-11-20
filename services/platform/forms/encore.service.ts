import { Service } from "encore.dev/service";

import {
  humanOnly,
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  readOnlyGuard,
} from "../../lib/read-only";
import { principalGuard } from "../../lib/principal-guard";

/**
 * forms — academy-authored, versioned forms (row 12.37, ADR 0027, decision D-5). Stores the
 * `@academorix/forms` StoredForm document as drafts and published versions; renderers read only a
 * published version. Submissions are stored by the target's owner (people, enrolment), never here.
 */
export default new Service("forms", {
  middlewares: [
    principalGuard,
    readOnlyAuthExposed,
    readOnlyAuthInternal,
    readOnlyGuard,
    humanOnly,
  ],
});
