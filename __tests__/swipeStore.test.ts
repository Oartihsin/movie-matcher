import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSwipeStore } from '../src/stores/swipeStore';
import { supabase } from '../src/lib/supabase';
import { fetchFeedBatch } from '../src/lib/tmdb';
import type { TMDBMovie } from '../src/types/tmdb';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('../src/lib/supabase', () => ({
  supabase: { rpc: jest.fn(), from: jest.fn() },
}));
jest.mock('../src/lib/tmdb', () => ({ fetchFeedBatch: jest.fn() }));

const rpcMock = supabase.rpc as jest.Mock;
const fromMock = supabase.from as jest.Mock;
const fetchFeedBatchMock = fetchFeedBatch as jest.Mock;
const upsertMock = jest.fn();

function movie(id: number): TMDBMovie {
  return {
    id,
    title: `Movie ${id}`,
    overview: '',
    poster_path: `/${id}.jpg`,
    backdrop_path: null,
    release_date: '2026-01-01',
    vote_average: 8,
    vote_count: 100,
    genre_ids: [28],
    popularity: 10,
    original_language: 'en',
    adult: false,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('swipe store failure handling', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    useSwipeStore.getState().reset();
    useSwipeStore.setState({
      movies: Array.from({ length: 10 }, (_, index) => movie(index + 1)),
      currentIndex: 0,
      feedCycle: 0,
      isLoading: false,
      loadError: null,
      likedMovieIds: new Set(),
      sessionSwipedIds: new Set(),
      pendingSwipes: [],
      isOutboxHydrated: false,
      preferredGenres: [],
      preferredLanguages: [],
    });
    fromMock.mockReturnValue({ upsert: upsertMock });
    upsertMock.mockResolvedValue({ error: null });
    rpcMock.mockResolvedValue({ data: true, error: null });
  });

  it('records a movie only once when controls are triggered repeatedly', async () => {
    await useSwipeStore.getState().recordSwipe('user-1', 1, true);
    await useSwipeStore.getState().recordSwipe('user-1', 1, true);

    expect(useSwipeStore.getState().currentIndex).toBe(1);
    expect(upsertMock).toHaveBeenCalledTimes(1);
  });

  it('queues a rate-limited swipe instead of dropping it', async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });

    await useSwipeStore.getState().recordSwipe('user-1', 1, true);

    expect(useSwipeStore.getState().pendingSwipes).toEqual([
      { userId: 'user-1', movieId: 1, liked: true },
    ]);
    expect(upsertMock).not.toHaveBeenCalled();
  });

  it('keeps queued writes when the feed is reset or refreshed', () => {
    useSwipeStore.setState({
      pendingSwipes: [{ userId: 'user-1', movieId: 1, liked: true }],
    });

    useSwipeStore.getState().reset();

    expect(useSwipeStore.getState().pendingSwipes).toHaveLength(1);
  });

  it('persists and restores queued writes in AsyncStorage', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    upsertMock.mockResolvedValue({ error: { message: 'offline' } });

    await useSwipeStore.getState().recordSwipe('user-1', 1, true);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const stored = await AsyncStorage.getItem('movie-matcher-swipe-outbox');
    expect(JSON.parse(stored!)).toEqual([
      { userId: 'user-1', movieId: 1, liked: true },
    ]);

    useSwipeStore.setState({ pendingSwipes: [], isOutboxHydrated: false });
    await useSwipeStore.getState().hydratePendingSwipes();
    expect(useSwipeStore.getState().pendingSwipes).toEqual([
      { userId: 'user-1', movieId: 1, liked: true },
    ]);
  });

  it('does not drop writes queued while an earlier flush is in flight', async () => {
    const rateLimit = deferred<{ data: boolean; error: null }>();
    rpcMock.mockReturnValue(rateLimit.promise);
    const firstSwipe = { userId: 'user-1', movieId: 1, liked: true };
    const secondSwipe = { userId: 'user-1', movieId: 2, liked: false };
    useSwipeStore.setState({ pendingSwipes: [firstSwipe] });

    const flushing = useSwipeStore.getState().flushPendingSwipes('user-1');
    useSwipeStore.setState((state) => ({
      pendingSwipes: [...state.pendingSwipes, secondSwipe],
    }));
    rateLimit.resolve({ data: true, error: null });
    await flushing;

    expect(useSwipeStore.getState().pendingSwipes).toEqual([secondSwipe]);
  });

  it('does not let an older feed response overwrite a newer refresh', async () => {
    const first = deferred<TMDBMovie[]>();
    const second = deferred<TMDBMovie[]>();
    fetchFeedBatchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    rpcMock.mockImplementation((_name, args) => Promise.resolve({
      data: args.p_movie_ids,
      error: null,
    }));

    const firstLoad = useSwipeStore.getState().loadMovies(0);
    const secondLoad = useSwipeStore.getState().loadMovies(0);
    second.resolve([movie(2)]);
    await secondLoad;
    first.resolve([movie(1)]);
    await firstLoad;

    expect(useSwipeStore.getState().movies.map((item) => item.id)).toEqual([2]);
  });

  it('surfaces dedup service failures instead of showing already-swiped movies', async () => {
    fetchFeedBatchMock.mockResolvedValue([movie(1)]);
    rpcMock.mockResolvedValue({ data: null, error: { message: 'database unavailable' } });

    await useSwipeStore.getState().loadMovies(0);

    expect(useSwipeStore.getState().loadError).toBe('database unavailable');
    expect(useSwipeStore.getState().movies).toEqual([]);
    expect(useSwipeStore.getState().isLoading).toBe(false);
  });
});
