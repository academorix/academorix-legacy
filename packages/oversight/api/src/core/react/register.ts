import type { RegisterSearchQuery } from "../../contracts/register";
import { useOversightRead } from "./hooks";

/** The public register: no session is needed for any of these. */
export const useRegisterSearch = (query: RegisterSearchQuery = {}) =>
  useOversightRead("register", "searchRegister", query, { keepPrevious: true });

export const useRegisterEntry = (slug: string | null) =>
  useOversightRead(
    "register",
    "getRegisterEntry",
    { slug: slug ?? "" },
    { enabled: slug !== null },
  );

/** The authority, the public profile, the emergency numbers and how to reach the authority. */
export const useRegisterContext = () =>
  useOversightRead("register", "getRegisterContext", undefined, {
    staleTime: Number.POSITIVE_INFINITY,
  });
