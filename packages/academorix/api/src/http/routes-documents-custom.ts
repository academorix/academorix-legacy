import type { HttpRoutes } from "./routes";
import { uploadFile } from "./routes-ops";

/*
 * The documents routes the generator does not write (`routes-documents.ts` is generated from
 * tools/scripts/data/contract-parts/documents.json). `attachDocumentFile` first uploads the
 * file through the files service (slot, signed PUT, confirm), so it is more than one call.
 */

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const DOCUMENTS_CUSTOM_ROUTES: HttpRoutes = {
  attachDocumentFile: {
    service: "documents",
    endpoint:
      "POST /files/uploads → PUT signed URL → PUT /files/:id/complete → PUT /documents/:documentId/file",
    impl: (c) => async (i) => {
      const fileId = await uploadFile(c.enc, i.idempotencyKey, "document", i.file);
      return wire(
        c.enc.documents.attachDocumentFile(i.documentId, {
          idempotencyKey: i.idempotencyKey,
          fileId,
        }),
      );
    },
  },
};
