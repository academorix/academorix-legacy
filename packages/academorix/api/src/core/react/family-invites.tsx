import { endpointKey, type EndpointSpec } from "../endpoint-registry";
import { useEndpointQuery } from "./endpoint-hooks";

/*
 * Family-invite hooks (the join screen). The preview needs no session and does not retry (an
 * expired or unknown token is an answer). Accept and decline are writes (an idempotency key per
 * tap, reused on retry); both change who the account can see, so every read is refreshed after.
 *
 * Generated (row 14.4): accept and decline come from `generated/hooks/family-invites.ts`
 * (`pnpm academorix gen hooks`); this file keeps the names screens import. The preview is written here:
 * since ACA-2952 R1 it is `POST /people/invites/preview` with the token in the BODY (never an API
 * path, which request logs keep), and the registry counts every POST as a write, which it is not.
 */

export {
  useAcceptFamilyInviteMutation as useAcceptFamilyInvite,
  useDeclineFamilyInviteMutation as useDeclineFamilyInvite,
} from "../generated/hooks/family-invites";

/** `POST /people/invites/preview` (people.previewFamilyInvite): a read with the token in the body. */
const previewSpec: EndpointSpec = {
  resource: "family-invites",
  op: "get",
  method: "POST",
  params: ["token"],
};

/** The invite's preview; pass null (or undefined) until the token is known. Never retried. */
export const useFamilyInvitePreview = (token: string | null | undefined) =>
  useEndpointQuery(previewSpec, { token }, (api) => api.previewFamilyInvite(token as string), {
    enabled: token != null,
    retry: false,
  });

export const familyInviteKeys = {
  preview: (token: string) => endpointKey(previewSpec, { token }),
};
