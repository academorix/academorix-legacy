# files — the console's upload field

Every file the console uploads (documents, logos and branding images, message attachments,
templates, photos) goes through **`<FileDropzone>`**, which is built on the HeroUI Pro
`DropZone` and the **`useFileUpload`** hook of `@academorix/api/react`. Do not build another
uploader, and never `fetch` a bucket URL from a screen.

## Flow (services/platform/files)

`requestUpload` (`POST /files/uploads`, Idempotency-Key, purpose, name, mime, size, SHA-256)
→ PUT to the single-use `uploadUrl` on our API, which writes the private bucket (XMLHttpRequest, so there is progress and abort; never a bucket URL — the bucket has no browser CORS)
→ `completeUpload` (`PUT /files/:fileId/complete`) → `scanning` → the virus scan (GuardDuty in the
cloud, an EICAR check locally) marks it `clean`, `infected` or `unscannable`. Files are private. The form keeps **FileRefs** and nothing else
(`{ id, name, mime, sizeBytes, status }`). The owning service attaches them to its record. A
download URL is signed for each read and expires after 5 minutes (`useFileDownloadUrl`).

Limits come from `@academorix/api` and match the service: `UPLOAD_PURPOSES` (one per kind of
record — `document`, `card_photo`, `incident_attachment`, `safeguarding_evidence`,
`commerce_attachment`, `finance_document`, `expense_receipt` … see `files.ts`; the owning
service checks the purpose before it attaches a file to its record),
`UPLOAD_ACCEPTED_MIME` (PDF, JPEG, PNG, HEIC, WebP), `UPLOAD_IMAGE_MIME`,
`UPLOAD_MAX_BYTES` (10 MB) and `UPLOAD_MAX_FILES` (5).

## `<FileDropzone>`

```tsx
import { FileDropzone } from "@/components/platform/files/file-dropzone";

const [logo, setLogo] = useState<FileRef | null>(null);
const [busy, setBusy] = useState(false);

<FileDropzone
  purpose="template"
  label={t("…")}            // optional, defaults to "Drag a file here or click to browse"
  description={t("…")}      // optional, defaults to "<types> up to <size> each"
  accept={["image/*"]}      // optional, narrowed to what the service accepts
  maxSizeBytes={2 * 1024 * 1024} // optional, capped at 10 MB
  value={logo}
  onChange={setLogo}
  onBusyChange={setBusy}     // block submit while busy
  isRequired
/>
<Button isDisabled={busy || !logo}>Save</Button>
```

Multiple: `multiple value={refs} onChange={setRefs} maxFiles={5}` (`FileRef[]`).

The field has drag and drop, plus a "Choose files" button that works with click and keyboard.
Each file gets a row with its name, size and a progress bar. A row shows one of these states:
preparing, uploading %, checking for viruses, ready, failed the scan, couldn't be scanned, or failed. Every row has
remove, and a failed row also has try again. JPEG, PNG and WebP files show a thumbnail. It
comes from a local object URL, revoked on remove and on unmount. A file that is already saved
gets its thumbnail from a signed URL instead. Type, size, name and count problems appear in a
`role="alert"` list.

A file that fails the virus scan (or can't be scanned) is removed from `value` and its row stays to explain why. A
file can still be `scanning` when the form is saved. The owning service accepts it, and it
can't be downloaded until it is clean. All strings are `files.*` keys (en / ar / ru). The
layout uses logical properties only, and the file names are wrapped in `<bdi>`.

## `<MediaPicker>` (ACA-893)

Every `<FileDropzone>` also renders the shared **`<MediaPicker>`** (`media-picker.tsx`). It shows
a "Choose from the media library" button only where the slot may take a library photo
(`MEDIA_USE_TARGETS`: `community_media`, `activity_attachment`), only when the slot accepts
WebP, and only for members with `media.manage` (owners and admins). Picking a photo calls
`useCopyLibraryMedia`: the server re-checks the owner service's consent, copies the photo's
EXIF-free WebP into a new file of the slot's purpose and hands back a clean `FileRef`, which the
dropzone keeps like an upload. The library page itself is `/communication/media`
(`dashboard/media/media-library-view.tsx`). Never build another library picker.

## `useFileUpload({ purpose })`

For custom UIs. It returns `{ purpose, limits, upload(file, { onProgress, signal, idempotencyKey }),
checkStatus(fileId), pollStatus(fileId, { signal }) }`. `upload` resolves a `FileRef`. It
rejects with an `ApiError` (show its message) or an abort (`isUploadAborted`). Before any
request, check a file with `checkUploadFile(file, { accept, maxSizeBytes })`, which returns
`"name" | "type" | "empty" | "size" | null`.
