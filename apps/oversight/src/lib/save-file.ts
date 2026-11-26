/*
 * Hands the person a file whose bytes this page already holds (an export the server made, fetched
 * through its signed link into a blob): no address, nothing sent. The one place a file is saved.
 * The name is the server's own (`ExportFile.name`, `FileDownload.fileName`).
 */
export function saveBlob(blob: Blob, fileName: string): boolean {
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.rel = "noopener";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    /* a blocked download: nothing was given and nothing is claimed */
    return false;
  }
}
