import type { UploadSource } from "@academorix/api";

/*
 * A picked local image (`file://…`) as the named blob `useFileUpload().upload` takes. React
 * Native's fetch reads a local URI into a Blob; the name is what the academy sees in its
 * documents queue, so it is the record kind plus the picker's extension, never the device path.
 */
export async function uploadSourceFromUri(
  uri: string,
  baseName: string,
  read: (uri: string) => Promise<{ blob(): Promise<Blob> }> = fetch,
): Promise<UploadSource> {
  const blob = await (await read(uri)).blob();
  const ext = uri.split("?")[0]!.split(".").pop()?.toLowerCase();
  const name = ext && /^[a-z0-9]{2,5}$/.test(ext) ? `${baseName}.${ext}` : `${baseName}.jpg`;
  return Object.assign(blob, { name });
}
