import type { CustomAttributeEntity } from "@academorix/domain";
import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/* Custom fields (row 2.52b): the academy's own fields on an enrollment. */

export const customAttributeKeys = {
  all: ["custom-attributes"] as const,
  list: (q: { entityType?: CustomAttributeEntity; includeArchived?: boolean }) =>
    ["custom-attributes", q] as const,
};

export const useCustomAttributes = (
  q: { entityType?: CustomAttributeEntity; includeArchived?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: customAttributeKeys.list(q),
    queryFn: () => api.customAttributes(q),
  });
};
export const useCreateCustomAttribute = () =>
  usePageWrite("createCustomAttribute", customAttributeKeys.all);
export const useUpdateCustomAttribute = () =>
  usePageWrite("updateCustomAttribute", customAttributeKeys.all);
export const useArchiveCustomAttribute = () =>
  usePageWrite("archiveCustomAttribute", customAttributeKeys.all);
