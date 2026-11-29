/*
 * Who may sign a retire of a roll-ledger record (ACA-2851 r4, CTO Idris 29 Nov 2026, FIG-88; docs/runbooks/ci.md 8a).
 *
 * A retire takes TWO different people from this list: one proposes, a second approves, and each signs the retire's exact
 * text with the SSH key listed here (`ssh-keygen -Y sign -n deploy-retire@academorix.com`). The server checks both
 * signatures against these keys (deploy-retire-signature.ts); a name or key that is not here signs nothing.
 *
 * Public keys only (`ssh-ed25519 …` or a hardware-backed `sk-ssh-ed25519@openssh.com …` line, as in `~/.ssh/*.pub`):
 * never a private key, a token or any other secret. Every name and every key appears once (deploy-retire.test.ts), so one
 * person cannot hold two entries. "Every key" means the raw key material: the same key listed again as `ssh-ed25519`
 * and as `sk-ssh-ed25519@openssh.com`, or with another comment or name, makes the whole list unusable (r5). Two
 * different keys of ONE person cannot be told apart by any code: that rests on the reviewer of this file, who checks
 * that each entry is a different human and that a hardware-key entry really is one (runbook 8a). Changing this list is a
 * reviewed commit that the CTO approves, and it takes effect only with the release that carries it, so a deploy-token
 * holder cannot add a name.
 *
 * Empty until the owner and the CTO add the first approvers (an owner step, runbook 8a): while it holds fewer than two
 * people, every retire is refused.
 */

export interface RetireApprover {
  /** A short handle, 2-32 characters: lower-case letters, digits and hyphens, starting with a letter. */
  name: string;
  /** The person's SSH public key line. */
  key: string;
}

export const RETIRE_APPROVERS: readonly RetireApprover[] = [];
