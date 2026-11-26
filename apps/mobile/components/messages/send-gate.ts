/**
 * Why a new message cannot be sent yet. A conversation with other people is sent only after the
 * server's recipient preview (it names who will see it and adds the automatic guardian copy for a
 * minor) was read and said fine: while it is still loading, when it failed, or when it was
 * refused, there is no send, never an unconfirmed one. The screen says which in words.
 */
export type SendBlock = "recipients" | "checking" | "failed" | "refused" | null;

export function sendBlockFor(input: {
  mode: "direct" | "group" | "team";
  pickedCount: number;
  preview: { isError: boolean; data?: { ok: boolean } | undefined };
}): SendBlock {
  if (input.mode === "team") return null;
  if (input.pickedCount < (input.mode === "group" ? 2 : 1)) return "recipients";
  if (input.preview.isError) return "failed";
  if (!input.preview.data) return "checking";
  return input.preview.data.ok ? null : "refused";
}
