import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/*
 * Showcase hooks (spec 059). Every key sits under "showcase"; every write adds its idempotency
 * key and refreshes every Showcase read (and "admin" / "audit"). Reads carrying signed links (a
 * piece's thumbnails, the outputs, the media library) are re-read every 4 minutes and never kept
 * once unused (the links last 5). The server refuses everything while the module is off
 * (`showcase_module_off`); pass `enabled = false` where the screen already knows it is.
 */

export const showcaseKeys = {
  all: ["showcase"] as const,
  home: () => ["showcase", "home"] as const,
  pieces: () => ["showcase", "pieces"] as const,
  piece: (id: string) => ["showcase", "piece", id] as const,
  outputs: (pieceId: string) => ["showcase", "outputs", pieceId] as const,
  renders: (state: string | undefined) => ["showcase", "renders", state ?? "all"] as const,
  media: (purpose: string | undefined) => ["showcase", "media", purpose ?? "all"] as const,
};

/** The first page of a paged read: no cursor yet (a cursor or null after it). */
const firstPage = (): string | null => null;

const SIGNED = { staleTime: 4 * 60_000, refetchInterval: 4 * 60_000, gcTime: 0 } as const;

export const useShowcaseHome = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: showcaseKeys.home(), queryFn: () => api.showcaseHome(), enabled });
};

/** The academy's pieces, newest-changed first (up to 100: the home's list). */
export const useShowcasePieces = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: showcaseKeys.pieces(),
    queryFn: async () => (await api.showcasePieces({ limit: 100 })).items,
    enabled,
  });
};

export const useShowcasePiece = (id: string | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: showcaseKeys.piece(id ?? ""),
    queryFn: () => api.showcasePiece(id ?? ""),
    enabled: id !== undefined,
    retry: false,
    ...SIGNED,
  });
};

export const useShowcaseOutputs = (pieceId: string | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: showcaseKeys.outputs(pieceId ?? ""),
    queryFn: () => api.showcaseOutputs(pieceId ?? ""),
    enabled: pieceId !== undefined,
    retry: false,
    ...SIGNED,
  });
};

const rendersQuery = (api: ReturnType<typeof useApi>, state: string | undefined) => ({
  queryKey: showcaseKeys.renders(state),
  queryFn: () => api.showcaseRenders({ state, limit: 100 }),
  // Refreshed every 10 seconds while anything is rendering or waiting.
  refetchInterval: (q: {
    state: { data?: { counts: { rendering: number; waiting: number } } };
  }) => {
    const c = q.state.data?.counts;
    return c && c.rendering + c.waiting > 0 ? 10_000 : false;
  },
});

/** The queue: the newest 100 renders, today's counts and the month. */
export const useShowcaseRenders = (state?: string, enabled = true) => {
  const api = useApi();
  return useQuery({ ...rendersQuery(api, state), enabled });
};

/** The same read, as the list's rows only (one request: the key is shared). */
export const useShowcaseRenderRows = (state?: string, enabled = true) => {
  const api = useApi();
  return useQuery({ ...rendersQuery(api, state), enabled, select: (d) => d.items });
};

/** The media library as Showcase may read it (`showcase.edit`): the MediaPicker's source. */
export const useShowcaseMedia = (purpose?: string, enabled = true) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: showcaseKeys.media(purpose),
    queryFn: ({ pageParam }) =>
      api.showcaseMedia({ purpose, cursor: pageParam ?? undefined, limit: 30 }),
    initialPageParam: firstPage(),
    getNextPageParam: (last) => last.nextCursor,
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
    ...SIGNED,
  });
};

export const useCreateShowcasePiece = () => usePageWrite("createShowcasePiece", ["showcase"]);
export const useUpdateShowcasePiece = () => usePageWrite("updateShowcasePiece", ["showcase"]);
export const useDeleteShowcasePiece = () => usePageWrite("deleteShowcasePiece", ["showcase"]);
export const useAddShowcaseSource = () => usePageWrite("addShowcaseSource", ["showcase"]);
export const useRemoveShowcaseSource = () => usePageWrite("removeShowcaseSource", ["showcase"]);
export const useRenderShowcasePiece = () => usePageWrite("renderShowcasePiece", ["showcase"]);
export const useCancelShowcaseRender = () => usePageWrite("cancelShowcaseRender", ["showcase"]);
export const useRetryShowcaseRender = () => usePageWrite("retryShowcaseRender", ["showcase"]);
export const usePublishShowcaseRender = () =>
  usePageWrite("publishShowcaseRender", ["showcase", "community"]);
export const useDownloadShowcaseOutput = () => usePageWrite("downloadShowcaseOutput", ["showcase"]);
