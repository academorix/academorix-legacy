import type { CustomAttributeEntity } from "@academorix/domain";

import { endpointKeys, resourceRoots } from "../generated/query-keys";

/*
 * Custom fields (row 2.52b): the academy's own fields on an enrollment.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/custom-attributes.ts`
 * (`pnpm academorix gen hooks`); this file keeps the names screens import.
 */

export {
  useArchiveCustomAttributeMutation as useArchiveCustomAttribute,
  useCreateCustomAttributeMutation as useCreateCustomAttribute,
  useCustomAttributes,
  useUpdateCustomAttributeMutation as useUpdateCustomAttribute,
} from "../generated/hooks/custom-attributes";

export const customAttributeKeys = {
  all: resourceRoots["custom-attributes"],
  list: (q: { entityType?: CustomAttributeEntity; includeArchived?: boolean }) =>
    endpointKeys.customAttributes.customAttributes(q),
};
