/*
 * Who may sign a retire of a roll-ledger record (ACA-2851 r4, CTO Idris 29 Nov 2026, FIG-88; apps/academorix/docs/src/internal/runbooks/ci.md 8a).
 *
 * A retire takes TWO different people from this list: one proposes, a second approves, and each signs the retire's exact
 * text with the SSH key listed here (`ssh-keygen -Y sign -n deploy-retire@academorix.com`). The server checks both
 * signatures against these keys (deploy-retire-signature.ts); a name or key that is not here signs nothing.
 *
 * Public keys only (`ssh-ed25519 …` or a hardware-backed `sk-ssh-ed25519@openssh.com …` line, as in `~/.ssh/*.pub`):
 * never a private key, a token or any other secret. Any other key type (ECDSA, sk-ECDSA, RSA, DSA, a certificate or an
 * unknown type) makes the whole list unusable (r7). Every name and every key appears once (deploy-retire.test.ts), so
 * one person cannot hold two entries. "Every key" means the CANONICAL key material, the 32 key bytes with the sign bit
 * (the top bit of byte 31) cleared: the same key listed again as `ssh-ed25519` and as `sk-ssh-ed25519@openssh.com`, as
 * A and as its negation -A (the sign bit flipped: one private scalar signs for both), or with another comment or name,
 * makes the whole list unusable (r5, r7); so does a key outside the prime-order subgroup (A + T with T of small order,
 * which A's own scalar signs for). Two different keys of ONE person cannot be told apart by any code: that
 * rests on the reviewer of this file, who checks that each entry is a different human and that a hardware-key entry
 * really is one (runbook 8a). Changing this list is a reviewed commit that the owner and Qossai approve, and it takes
 * effect only
 * with the release that carries it, so a deploy-token holder cannot add a name.
 *
 * Empty until the owner and Qossai add the first approvers (an owner step, runbook 8a): while it holds fewer than two
 * people, every retire is refused.
 */

export interface RetireApprover {
  /** A short handle, 2-32 characters: lower-case letters, digits and hyphens, starting with a letter. */
  name: string;
  /** The person's SSH public key line. */
  key: string;
}

export const RETIRE_APPROVERS: readonly RetireApprover[] = [];
