import { endpointKeys } from "../generated/query-keys";
import type { SharesApi } from "../platform/shares";

/*
 * Share-link hooks. Creating a link is a write (an idempotency key per tap, reused on retry);
 * nothing on screen lists links, so a write refreshes only "shares". `usePublicShare(token)` reads
 * a token's snapshot without a session (the landing's `/s/<token>` page in development); pass null
 * until there is a token.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/shares.ts` (`pnpm academorix gen hooks`); this
 * file keeps the names screens import.
 */

export {
  useCreateShareLinkMutation as useCreateShareLink,
  usePublicShare,
  useRevokeShareLinkMutation as useRevokeShareLink,
} from "../generated/hooks/shares";

export const shareKeys = {
  public: (token: string) => endpointKeys.shares.publicShare(token),
};

/** Distributes over the subject union, so `kind` still narrows the fields. */
type WithoutKey<T> = T extends unknown
  ? Omit<T, "idempotencyKey"> & { idempotencyKey?: string }
  : never;

export type CreateShareLinkInput = WithoutKey<Parameters<SharesApi["createShareLink"]>[0]>;
