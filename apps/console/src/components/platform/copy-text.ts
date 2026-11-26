/**
 * Copy a value to the clipboard (CopyValue, ACA-2155). False when there is no clipboard or the
 * browser refuses (no permission, an insecure page), so the caller can say "copy it by hand".
 */
export async function copyText(
  value: string,
  clipboard: Pick<Clipboard, "writeText"> | undefined = globalThis.navigator?.clipboard,
): Promise<boolean> {
  if (!clipboard) return false;
  try {
    await clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}
