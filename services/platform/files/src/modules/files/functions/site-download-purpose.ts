/**
 * The `site_download` purpose (sites revamp wave 3f, canvas EditorEmbedBlocks "Download: a PDF
 * from your files, like a camp timetable"): a PDF on an academy's public website. Owned by
 * marketing (the academy's site, owner id `site`), PDF only, at most 10 MB, scan-gated; signed only
 * through marketing (`ownedFileUrl`) for `GET /sites/download/:key`, after its own check that the
 * file is on a section a visitor can see. Never readable through `downloadUrl` past its uploader.
 */
export const SITE_DOWNLOAD_PURPOSE = "site_download";

/** The one type a website download may be. */
export const SITE_DOWNLOAD_MIME = "application/pdf";
