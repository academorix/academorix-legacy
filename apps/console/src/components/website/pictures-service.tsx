import type { SiteImageView } from "@academorix/api";
import {
  useApi,
  useFileUpload,
  useRegisterSiteImage,
  useSiteImages,
  useUpdateSiteImage,
} from "@academorix/api/react";
import { useMemo, type ReactNode } from "react";

import {
  SitePicturesProvider,
  type PictureDeclaration,
  type SitePicture,
  type SitePictureService,
} from "./panel-pictures";

/*
 * The Website editor's picture service (content contract §2; canvas EditorImages, EditorPhotoGate)
 * over the API's website picture hooks: the site's pictures (`useSiteImages`), an upload through
 * platform/files with purpose `site_image` then `registerSiteImage` with who is in it, a change of
 * the declaration (`updateSiteImage`), and a 5-minute thumbnail link (`siteImagePreviewUrl`).
 * Marketing answers each picture's consent check ("Checked at save: N of M"); the editor never
 * decides it. Mounted once around the editor (slots.tsx).
 */

const toPicture = (v: SiteImageView): SitePicture => ({
  key: v.key,
  people: v.people,
  athletes: [...v.athletes],
  width: v.width,
  height: v.height,
  state: v.state,
  removed: v.removed,
  consent: v.consent,
});

/** Only children are tagged; any other answer sends no tags. */
const declaration = (d: PictureDeclaration) => ({
  people: d.people,
  athletes: d.people === "athletes" ? d.athletes : [],
});

export function SitePicturesService({ children }: { children: ReactNode }) {
  const api = useApi();
  const list = useSiteImages();
  const { mutateAsync: register } = useRegisterSiteImage();
  const { mutateAsync: update } = useUpdateSiteImage();
  const { upload } = useFileUpload({ purpose: "site_image" });

  const service = useMemo<SitePictureService>(
    () => ({
      pictures: {
        data: list.data?.images.map(toPicture),
        isPending: list.isPending,
        isError: list.isError,
        error: list.error,
        refetch: list.refetch,
      },
      add: async (file, d, o) => {
        const ref = await upload(file, { onProgress: o.onProgress, signal: o.signal });
        return toPicture(await register({ fileId: ref.id, ...declaration(d) }));
      },
      declare: async (key, d) => toPicture(await update({ key, ...declaration(d) })),
      thumbnail: async (key, width) => (await api.siteImagePreviewUrl(key, width)).url,
    }),
    [
      api,
      list.data,
      list.isPending,
      list.isError,
      list.error,
      list.refetch,
      upload,
      register,
      update,
    ],
  );
  return <SitePicturesProvider value={service}>{children}</SitePicturesProvider>;
}
