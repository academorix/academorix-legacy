import { newIdempotencyKey } from "@academorix/api";
import { useApi } from "@academorix/api/react";
import type { SiteNewsListWire, SiteNewsPostInput, SiteNewsPostWire } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

/*
 * The Website editor's news posts (canvas SiteNewsMore "Posts in the editor", "Writing a post"),
 * over the marketing endpoints (`services/comms/marketing/site-news.ts`):
 *
 *   listSiteNews        GET    /marketing/site/v2/news
 *   createSiteNews      POST   /marketing/site/v2/news
 *   saveSiteNews        PUT    /marketing/site/v2/news/:id
 *   publishSiteNews     POST   /marketing/site/v2/news/:id/publish     (`at` = schedule)
 *   unpublishSiteNews   POST   /marketing/site/v2/news/:id/unpublish
 *   deleteSiteNews      DELETE /marketing/site/v2/news/:id
 *
 * The calls go through the console's API client by name; until the route table in
 * `@academorix/api` maps them (lead: the w3-news report, "API wiring"), the client answers "not
 * available" and the panel shows that state. Every write carries an idempotency key and refreshes
 * the list. The keys sit under "marketing" so a site publish refreshes them too. This file moves
 * into `@academorix/api/react` with the generated hooks.
 */

interface NewsApi {
  listSiteNews(): Promise<SiteNewsListWire>;
  createSiteNews(i: { idempotencyKey: string; post: SiteNewsPostInput }): Promise<SiteNewsPostWire>;
  saveSiteNews(i: {
    idempotencyKey: string;
    id: string;
    version: number;
    post: SiteNewsPostInput;
  }): Promise<SiteNewsPostWire>;
  publishSiteNews(i: {
    idempotencyKey: string;
    id: string;
    version: number;
    at?: string | null;
  }): Promise<SiteNewsPostWire>;
  unpublishSiteNews(i: {
    idempotencyKey: string;
    id: string;
    version: number;
  }): Promise<SiteNewsPostWire>;
  deleteSiteNews(i: { idempotencyKey: string; id: string }): Promise<{ deleted: boolean }>;
}

/** The client, read through the names the route table maps (see the note above). */
const useNewsApi = (): NewsApi => useApi() as unknown as NewsApi;

export const newsKeys = {
  list: ["marketing", "site-news"] as const,
};

/** Every post of the academy's website, newest change first. */
export function useSiteNews(enabled = true) {
  const api = useNewsApi();
  return useQuery({
    queryKey: newsKeys.list,
    queryFn: () => api.listSiteNews(),
    enabled,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** The list with one post put back in its place (or added first), so the panel shows it at once. */
function withPost(list: SiteNewsListWire | undefined, post: SiteNewsPostWire) {
  if (!list) return list;
  const rest = list.posts.filter((p) => p.id !== post.id);
  return { ...list, posts: [post, ...rest] };
}

function usePostWrite<I>(
  call: (api: NewsApi, input: I & { idempotencyKey: string }) => Promise<SiteNewsPostWire>,
) {
  const api = useNewsApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => call(api, { ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (post) =>
      qc.setQueryData<SiteNewsListWire | undefined>(newsKeys.list, (l) => withPost(l, post)),
    onSettled: () => qc.invalidateQueries({ queryKey: newsKeys.list }),
  });
}

export const useCreateSiteNews = () =>
  usePostWrite<{ post: SiteNewsPostInput }>((api, i) => api.createSiteNews(i));

export const useSaveSiteNews = () =>
  usePostWrite<{ id: string; version: number; post: SiteNewsPostInput }>((api, i) =>
    api.saveSiteNews(i),
  );

export const usePublishSiteNews = () =>
  usePostWrite<{ id: string; version: number; at?: string | null }>((api, i) =>
    api.publishSiteNews(i),
  );

export const useUnpublishSiteNews = () =>
  usePostWrite<{ id: string; version: number }>((api, i) => api.unpublishSiteNews(i));

export function useDeleteSiteNews() {
  const api = useNewsApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteSiteNews({ idempotencyKey: newIdempotencyKey(), id }),
    onSuccess: (_r, id) =>
      qc.setQueryData<SiteNewsListWire | undefined>(newsKeys.list, (l) =>
        l ? { ...l, posts: l.posts.filter((p) => p.id !== id) } : l,
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: newsKeys.list }),
  });
}
