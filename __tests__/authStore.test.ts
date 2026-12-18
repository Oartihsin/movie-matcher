import { useAuthStore } from '../src/stores/authStore';
import { supabase } from '../src/lib/supabase';

jest.mock('../src/lib/supabase', () => ({
  supabase: { from: jest.fn() },
}));

const maybeSingleMock = jest.fn();
const fromMock = supabase.from as jest.Mock;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });
  return { promise, resolve };
}

describe('auth profile initialization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({
      user: null,
      session: null,
      profile: null,
      loading: true,
      isAuthenticated: false,
      isProfileComplete: false,
    });
    fromMock.mockReturnValue({
      select: () => ({ eq: () => ({ maybeSingle: maybeSingleMock }) }),
    });
  });

  it('stays loading until the profile fetch resolves', async () => {
    const response = deferred<{ data: unknown; error: null }>();
    maybeSingleMock.mockReturnValue(response.promise);
    useAuthStore.getState().setSession({ user: { id: 'user-1' } } as any, true);

    const fetching = useAuthStore.getState().fetchProfile();
    expect(useAuthStore.getState().loading).toBe(true);

    response.resolve({
      data: { id: 'user-1', username: 'ready', display_name: 'Ready' },
      error: null,
    });
    await fetching;

    expect(useAuthStore.getState().loading).toBe(false);
    expect(useAuthStore.getState().isProfileComplete).toBe(true);
  });

  it('does not remount routes for routine session updates', () => {
    useAuthStore.getState().setSession({ user: { id: 'user-1' } } as any, false);

    expect(useAuthStore.getState().loading).toBe(false);
  });

  it('finishes loading when the profile request fails', async () => {
    maybeSingleMock.mockResolvedValue({ data: null, error: { message: 'offline' } });
    useAuthStore.getState().setSession({ user: { id: 'user-1' } } as any, true);

    await useAuthStore.getState().fetchProfile();

    expect(useAuthStore.getState().loading).toBe(false);
    expect(useAuthStore.getState().isProfileComplete).toBe(false);
  });
});
