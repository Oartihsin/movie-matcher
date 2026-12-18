import { fetchPopularMovies } from '../src/lib/tmdb';
import type { TMDBMovie } from '../src/types/tmdb';

jest.mock('../src/lib/supabase', () => ({
  getSupabase: () => ({
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'user-token' } } }),
    },
  }),
}));

const fetchMock = jest.fn();
global.fetch = fetchMock;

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
    genre_ids: [],
    popularity: 10,
    original_language: 'en',
    adult: false,
  };
}

function response(results: TMDBMovie[]) {
  return {
    ok: true,
    json: async () => ({ page: 1, results, total_pages: 1, total_results: results.length }),
  };
}

describe('TMDB service failures', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('retries a transient network failure once', async () => {
    jest.useFakeTimers();
    fetchMock
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(response([movie(1)]));

    const promise = fetchPopularMovies(1);
    await jest.advanceTimersByTimeAsync(250);

    await expect(promise).resolves.toEqual([movie(1)]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a permanent rate-limit response', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429 });

    await expect(fetchPopularMovies(1)).rejects.toThrow('TMDB proxy error: 429');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('bounds hanging requests and returns a useful timeout error', async () => {
    jest.useFakeTimers();
    fetchMock.mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('Aborted');
        error.name = 'AbortError';
        reject(error);
      });
    }));

    const promise = fetchPopularMovies(1);
    const assertion = expect(promise).rejects.toThrow('Movie service timed out');
    await jest.advanceTimersByTimeAsync(20_250);

    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
