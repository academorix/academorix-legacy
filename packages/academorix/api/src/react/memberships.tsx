import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/* Memberships (Finance › Memberships). */

export const membershipKeys = { board: ["memberships", "board"] as const };

export const useAdminMemberships = () => {
  const api = useApi();
  return useQuery({ queryKey: membershipKeys.board, queryFn: () => api.adminMemberships() });
};
export const useAdminUpdateMembership = () =>
  usePageWrite("adminUpdateMembership", ["memberships", "commerce"]);
