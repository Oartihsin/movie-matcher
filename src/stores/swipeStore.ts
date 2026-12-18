import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import type { TMDBMovie } from '../types/tmdb';
import { fetchFeedBatch } from '../lib/tmdb';
import { supabase } from '../lib/supabase';
import { PREFETCH_THRESHOLD } from '../lib/constants';

interface PendingSwipe {
  userId: string;
  movieId: number;
  liked: boolean;
}

export type SwipeResult = 'saved' | 'queued' | 'duplicate';

interface SwipeState {
  movies: TMDBMovie[];
  currentIndex: number;
  feedCycle: number;
  isLoading: boolean;
  loadError: string | null;
  hasLoaded: boolean;
  likedMovieIds: Set<number>;
  sessionSwipedIds: Set<number>; // optimistic dedup for current session only
  pendingSwipes: PendingSwipe[]; // offline queue — retried on next opportunity
  isOutboxHydrated: boolean;
  preferredGenres: number[];
  preferredLanguages: string[];

  loadMovies: (cycle?: number, genreIds?: number[], languages?: string[], userId?: string) => Promise<void>;
  setPreferences: (genreIds: number[], languages: string[]) => void;
  hydratePendingSwipes: () => Promise<void>;
  recordSwipe: (userId: string, movieId: number, liked: boolean) => Promise<SwipeResult>;
  flushPendingSwipes: (userId?: string) => Promise<void>;
  reset: () => void;
}

let activeFeedRequest = 0;
let flushPromise: Promise<void> | null = null;
let hydrationPromise: Promise<void> | null = null;
let persistencePromise: Promise<void> = Promise.resolve();

const OUTBOX_STORAGE_KEY = 'movie-matcher-swipe-outbox';

function persistPendingSwipes(queue: PendingSwipe[]): void {
  persistencePromise = persistencePromise
    .then(() => AsyncStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(queue)))
    .catch((err) => {
      if (__DEV__) console.warn('Failed to persist swipe outbox:', err);
    });
}

async function saveSwipe(swipe: PendingSwipe): Promise<boolean> {
  let allowed = true;
  let rateLimitFailed = false;

  try {
    const { data, error } = await supabase.rpc('check_rate_limit', {
      p_user_id: swipe.userId,
      p_action: 'swipe',
      p_max_count: 60,
      p_window_seconds: 60,
    });
    allowed = data !== false;
    rateLimitFailed = !!error;
    if (error && __DEV__) console.warn('Rate limit check failed:', error.message);
  } catch (err) {
    rateLimitFailed = true;
    if (__DEV__) console.warn('Rate limit check failed:', err);
  }

  if (!allowed && !rateLimitFailed) return false;

  try {
    const { error } = await supabase
      .from('user_swipes')
      .upsert(
        { user_id: swipe.userId, tmdb_movie_id: swipe.movieId, liked: swipe.liked },
        { onConflict: 'user_id,tmdb_movie_id' }
      );
    if (error) throw error;
    return true;
  } catch (err: any) {
    if (__DEV__) console.warn('Swipe upsert failed:', err?.message ?? err);
    return false;
  }
}

function enqueueSwipe(queue: PendingSwipe[], swipe: PendingSwipe): PendingSwipe[] {
  const existingIndex = queue.findIndex(
    (item) => item.userId === swipe.userId && item.movieId === swipe.movieId
  );
  if (existingIndex === -1) return [...queue, swipe];

  return queue.map((item, index) => (index === existingIndex ? swipe : item));
}

export const useSwipeStore = create<SwipeState>((set, get) => ({
      movies: [],
      currentIndex: 0,
      feedCycle: 0,
      isLoading: false,
      loadError: null,
      hasLoaded: false,
      likedMovieIds: new Set(),
      sessionSwipedIds: new Set(),
      pendingSwipes: [],
      isOutboxHydrated: false,
      preferredGenres: [],
      preferredLanguages: [],

      setPreferences: (genreIds, languages) => {
        set({ preferredGenres: genreIds, preferredLanguages: languages });
      },

      hydratePendingSwipes: async () => {
        if (get().isOutboxHydrated) return;
        if (hydrationPromise) return hydrationPromise;

        hydrationPromise = (async () => {
          try {
            await persistencePromise;
            const stored = await AsyncStorage.getItem(OUTBOX_STORAGE_KEY);
            if (stored) {
              const parsed = JSON.parse(stored);
              const storedQueue: PendingSwipe[] = Array.isArray(parsed)
                ? parsed
                : parsed.state?.pendingSwipes ?? [];
              set((state) => ({
                pendingSwipes: storedQueue.reduce(
                  (queue, swipe) => enqueueSwipe(queue, swipe),
                  state.pendingSwipes
                ),
              }));
            }
          } catch (err) {
            if (__DEV__) console.warn('Failed to restore swipe outbox:', err);
          } finally {
            set({ isOutboxHydrated: true });
          }
        })().finally(() => {
          hydrationPromise = null;
        });

        return hydrationPromise;
      },

      loadMovies: async (cycle, genreIds, languages, userId) => {
        const requestId = ++activeFeedRequest;
        set({ isLoading: true, loadError: null });
        try {
          const { preferredGenres, preferredLanguages, feedCycle } = get();
          const genres = genreIds ?? preferredGenres;
          const langs = languages ?? preferredLanguages;
          const currentCycle = cycle ?? feedCycle;

          const allMovies = await fetchFeedBatch(genres, langs, currentCycle);
          if (requestId !== activeFeedRequest) return;

          const allIds = allMovies.map((m) => m.id);
          let unswipedIds = allIds;
          if (allIds.length > 0) {
            const { data, error } = await supabase.rpc('filter_unswiped_movie_ids', {
              p_movie_ids: allIds,
            });
            if (error) throw error;
            unswipedIds = data ?? allIds;
          }
          if (requestId !== activeFeedRequest) return;

          const unswipedSet = new Set<number>(unswipedIds);

          set((state) => {
            const pendingIds = new Set(
              state.pendingSwipes
                .filter((swipe) => !userId || swipe.userId === userId)
                .map((swipe) => swipe.movieId)
            );
            const existingIds = new Set(state.movies.map((movie) => movie.id));
            const newMovies = allMovies.filter(
              (movie) =>
                unswipedSet.has(movie.id) &&
                !state.sessionSwipedIds.has(movie.id) &&
                !pendingIds.has(movie.id) &&
                (currentCycle === 0 || !existingIds.has(movie.id))
            );

            return {
              movies: currentCycle === 0 ? newMovies : [...state.movies, ...newMovies],
              feedCycle: currentCycle + 1,
              isLoading: false,
              hasLoaded: true,
            };
          });
        } catch (err: any) {
          if (requestId !== activeFeedRequest) return;
          set((state) => ({
            movies: cycle === 0 || (cycle === undefined && state.feedCycle === 0)
              ? []
              : state.movies,
            isLoading: false,
            hasLoaded: true,
            loadError: err?.message ?? 'Failed to load movies',
          }));
        }
      },

      recordSwipe: async (userId, movieId, liked) => {
        const state = get();
        const currentMovie = state.movies[state.currentIndex];
        if (
          state.sessionSwipedIds.has(movieId) ||
          state.pendingSwipes.some(
            (swipe) => swipe.userId === userId && swipe.movieId === movieId
          ) ||
          currentMovie?.id !== movieId
        ) {
          return 'duplicate';
        }

        const nextIndex = state.currentIndex + 1;
        const newLiked = liked
          ? new Set([...state.likedMovieIds, movieId])
          : state.likedMovieIds;
        const newSwiped = new Set([...state.sessionSwipedIds, movieId]);

        set({ currentIndex: nextIndex, likedMovieIds: newLiked, sessionSwipedIds: newSwiped });

        const remaining = state.movies.length - nextIndex;
        if (remaining <= PREFETCH_THRESHOLD && !state.isLoading) {
          void get().loadMovies(undefined, undefined, undefined, userId);
        }

        void get().flushPendingSwipes(userId);

        const swipe = { userId, movieId, liked };
        if (await saveSwipe(swipe)) return 'saved';

        set((current) => ({ pendingSwipes: enqueueSwipe(current.pendingSwipes, swipe) }));
        persistPendingSwipes(get().pendingSwipes);
        return 'queued';
      },

      flushPendingSwipes: async (userId) => {
        if (flushPromise) return flushPromise;

        const snapshot = get().pendingSwipes.filter(
          (swipe) => !userId || swipe.userId === userId
        );
        if (snapshot.length === 0) return;

        flushPromise = (async () => {
          const completed = new Set<PendingSwipe>();
          for (const swipe of snapshot) {
            if (!(await saveSwipe(swipe))) break;
            completed.add(swipe);
          }

          if (completed.size > 0) {
            set((state) => ({
              pendingSwipes: state.pendingSwipes.filter((swipe) => !completed.has(swipe)),
            }));
            persistPendingSwipes(get().pendingSwipes);
          }
        })().finally(() => {
          flushPromise = null;
        });

        return flushPromise;
      },

      reset: () => {
        activeFeedRequest += 1;
        set({
          movies: [],
          currentIndex: 0,
          feedCycle: 0,
          isLoading: false,
          loadError: null,
          hasLoaded: false,
          likedMovieIds: new Set(),
          sessionSwipedIds: new Set(),
        });
      },
    }));
