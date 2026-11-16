/*
 * Gives the person a text file made on this device: no address, nothing sent. Used where the
 * demo can honestly hand over a file (a contract summary); a real PDF or export is the server's.
 */
export function downloadText(fileName: string, text: string): void {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    /* a blocked download: nothing was given and nothing is claimed */
  }
}
