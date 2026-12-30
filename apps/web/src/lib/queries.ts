import {
  QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ACTIVE_STATUSES,
  type ActivityDto,
  type CollectionDetailDto,
  type CollectionDto,
  type ConversationDto,
  type DashboardDto,
  type DuplicateGroupDto,
  type InsightsDto,
  type MemoryDetailDto,
  type MemoryListItemDto,
  type ModelsDto,
  type NotificationsDto,
  type PublicConfigDto,
  type RelatedDto,
  type SearchResultDto,
  type SessionDto,
  type ShareDto,
  type TagDto,
  type UsageDto,
  type VersionDto,
} from '@memora/shared';
import { ApiError, api, messageOf, type PageOf } from './api';

export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // A 4xx answer will not change by asking again.
        retry: (count, error) =>
          count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      },
      mutations: { onError: (error) => void toast.error(messageOf(error)) },
    },
  });

const isActive = (item: { status: MemoryListItemDto['status'] }) => ACTIVE_STATUSES.includes(item.status);
const POLL = 2000;

export interface MemoryFilters {
  type?: string;
  category?: string;
  tag?: string;
  collectionId?: string;
  favorite?: boolean;
  archived?: boolean;
  from?: string;
  to?: string;
  sort?: string;
}
type Pages = InfiniteData<PageOf<MemoryListItemDto>>;
const pollPages = (data: Pages | undefined) =>
  data?.pages.some((page) => page.items.some(isActive)) ? POLL : false;

export const useMemories = (filters: MemoryFilters) =>
  useInfiniteQuery({
    queryKey: ['memories', 'list', filters],
    queryFn: ({ pageParam, signal }) =>
      api.page<MemoryListItemDto>('/memories', { ...filters, cursor: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: (query) => pollPages(query.state.data),
  });
export const useTrash = () =>
  useInfiniteQuery({
    queryKey: ['memories', 'trash'],
    queryFn: ({ pageParam, signal }) =>
      api.page<MemoryListItemDto>('/memories/trash', { cursor: pageParam }, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
export const useMemory = (id: string) =>
  useQuery({
    queryKey: ['memories', 'detail', id],
    queryFn: ({ signal }) => api.get<MemoryDetailDto>(`/memories/${id}`, undefined, signal),
    // Opening a memory counts as a view, so it is not refetched just because the window regains focus.
    refetchOnWindowFocus: false,
  });
/** Polls the light status endpoint and reloads the memory once processing ends. */
export function useMemoryStatus(memory: MemoryDetailDto | undefined) {
  const client = useQueryClient();
  return useQuery({
    queryKey: ['memories', 'status', memory?.id, memory?.updatedAt],
    enabled: Boolean(memory && isActive(memory)),
    queryFn: async () => {
      const next = await api.get<Pick<MemoryDetailDto, 'status' | 'processingError'>>(
        `/memories/${memory!.id}/status`,
      );
      if (!isActive(next)) void client.invalidateQueries({ queryKey: ['memories'] });
      return next;
    },
    refetchInterval: POLL,
    staleTime: 0,
  });
}
export const useRelated = (id: string, ready: boolean) =>
  useQuery({
    queryKey: ['memories', 'related', id],
    queryFn: () => api.get<RelatedDto[]>(`/memories/${id}/related`),
    enabled: ready,
  });
export const useVersions = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['memories', 'versions', id],
    queryFn: () => api.get<VersionDto[]>(`/memories/${id}/versions`),
    enabled,
  });
export const useShares = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: ['shares', id],
    queryFn: () => api.get<ShareDto[]>(`/memories/${id}/shares`),
    enabled,
  });
export const useDuplicates = () =>
  useQuery({
    queryKey: ['memories', 'duplicates'],
    queryFn: () => api.get<DuplicateGroupDto[]>('/memories/duplicates'),
  });

export const useDashboard = () =>
  useQuery({
    queryKey: ['memories', 'dashboard'],
    queryFn: () => api.get<DashboardDto>('/dashboard'),
    refetchInterval: (query) => (query.state.data?.recent.some(isActive) ? POLL : false),
  });
export const useActivity = () =>
  useQuery({ queryKey: ['memories', 'activity'], queryFn: () => api.get<ActivityDto[]>('/activity') });
export const useInsights = () =>
  useQuery({ queryKey: ['insights'], queryFn: () => api.get<InsightsDto>('/insights') });
export const useUsage = () =>
  useQuery({ queryKey: ['usage'], queryFn: () => api.get<UsageDto>('/usage'), staleTime: 0 });
export const useModels = () =>
  useQuery({ queryKey: ['models'], queryFn: () => api.get<ModelsDto>('/ai/models'), staleTime: Infinity });
export const useSessions = () =>
  useQuery({ queryKey: ['sessions'], queryFn: () => api.get<SessionDto[]>('/users/me/sessions') });
export const useConfig = () =>
  useQuery({
    queryKey: ['config'],
    queryFn: () => api.get<PublicConfigDto>('/config'),
    staleTime: Infinity,
    // Notices when a Gemini key is added on the server.
    refetchInterval: (query) => (query.state.data?.aiAvailable === false ? 10_000 : false),
  });
export const useNotifications = () =>
  useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<NotificationsDto>('/notifications'),
    refetchInterval: 30_000,
  });

export const useCollections = () =>
  useQuery({ queryKey: ['collections'], queryFn: () => api.get<CollectionDto[]>('/collections') });
export const useCollection = (id: string) =>
  useQuery({
    queryKey: ['collections', id],
    queryFn: () => api.get<CollectionDetailDto>(`/collections/${id}`),
  });
export const useTags = () => useQuery({ queryKey: ['tags'], queryFn: () => api.get<TagDto[]>('/tags') });
export const useConversations = () =>
  useQuery({
    queryKey: ['conversations'],
    queryFn: () => api.page<ConversationDto>('/conversations', { limit: 50 }),
  });

export interface SearchParams {
  q: string;
  mode: string;
  type?: string;
  category?: string;
  from?: string;
  to?: string;
}
export const useSearch = (params: SearchParams) =>
  useQuery({
    queryKey: ['memories', 'search', params],
    queryFn: ({ signal }) => api.get<SearchResultDto>('/search', { ...params }, signal),
    enabled: params.q.trim().length > 0,
    placeholderData: (previous) => previous,
  });

/** Anything that changes memories can affect lists, counts, tags and collections. */
export function useRefreshMemories() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      ['memories', 'collections', 'tags', 'notifications'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
}

export function useMemoryAction<V = void>(action: (variables: V) => Promise<unknown>, success?: string) {
  const refresh = useRefreshMemories();
  return useMutation({
    mutationFn: action,
    onSuccess: () => {
      if (success) toast.success(success);
      return refresh();
    },
  });
}

/** Updates the star at once and puts it back if the server refuses. */
export function useToggleFavorite() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, value }: { id: string; value: boolean }) =>
      api.put(`/memories/${id}/favorite`, { value }),
    onMutate: async ({ id, value }) => {
      await client.cancelQueries({ queryKey: ['memories'] });
      const previous = client.getQueriesData({ queryKey: ['memories'] });
      const patch = <T extends { id: string }>(item: T) =>
        item.id === id ? { ...item, isFavorite: value } : item;
      client.setQueriesData<Pages>(
        { queryKey: ['memories', 'list'] },
        (data) =>
          data && { ...data, pages: data.pages.map((page) => ({ ...page, items: page.items.map(patch) })) },
      );
      client.setQueryData<MemoryDetailDto>(
        ['memories', 'detail', id],
        (data) => data && { ...data, isFavorite: value },
      );
      return { previous };
    },
    onError: (error, _variables, context) => {
      context?.previous.forEach(([key, data]) => client.setQueryData(key, data));
      toast.error(messageOf(error));
    },
    onSettled: () =>
      client.invalidateQueries({
        queryKey: ['memories'],
        refetchType: 'active',
        predicate: (query) => query.queryKey[1] !== 'detail',
      }),
  });
}
