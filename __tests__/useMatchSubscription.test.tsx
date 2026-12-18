import React from 'react';
import { act, create } from 'react-test-renderer';
import { useMatchSubscription } from '../src/hooks/useMatchSubscription';
import { useAuthStore } from '../src/stores/authStore';
import { useConnectionStore } from '../src/stores/connectionStore';
import { supabase } from '../src/lib/supabase';
import type { Connection } from '../src/types/app';

jest.mock('../src/lib/supabase', () => ({
  supabase: { channel: jest.fn(), removeChannel: jest.fn() },
}));

const channel = {
  on: jest.fn(),
  subscribe: jest.fn(),
};
channel.on.mockReturnValue(channel);
channel.subscribe.mockReturnValue(channel);

const connection: Connection = {
  id: 'connection-1',
  requester_id: 'user-1',
  addressee_id: 'user-2',
  status: 'accepted',
  created_at: '',
  updated_at: '',
  other_user_id: 'user-2',
  other_username: 'friend',
  other_display_name: 'Friend',
  other_avatar_url: null,
};

describe('match realtime lifecycle', () => {
  const roots: ReturnType<typeof create>[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    channel.on.mockReturnValue(channel);
    channel.subscribe.mockReturnValue(channel);
    (supabase.channel as jest.Mock).mockReturnValue(channel);
    useAuthStore.setState({ user: { id: 'user-1' } as any, isAuthenticated: true });
  });

  afterEach(() => {
    act(() => roots.forEach((root) => root.unmount()));
    roots.length = 0;
  });

  function renderSubscription() {
    function Harness() {
      useMatchSubscription();
      return null;
    }
    let root!: ReturnType<typeof create>;
    act(() => {
      root = create(<Harness />);
    });
    roots.push(root);
    return root;
  }

  it('loads connections on a fresh app open so notifications can start', () => {
    const fetchConnections = jest.fn().mockResolvedValue(undefined);
    useConnectionStore.setState({ connections: [], fetchConnections });

    renderSubscription();

    expect(fetchConnections).toHaveBeenCalledTimes(1);
  });

  it('subscribes only to accepted connections and cleans up on unmount', () => {
    useConnectionStore.setState({
      connections: [connection],
      fetchConnections: jest.fn().mockResolvedValue(undefined),
    });

    const root = renderSubscription();

    expect(channel.on).toHaveBeenCalledWith(
      'postgres_changes',
      expect.objectContaining({ filter: 'connection_id=eq.connection-1' }),
      expect.any(Function)
    );
    expect(channel.subscribe).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    roots.length = 0;
    expect(supabase.removeChannel).toHaveBeenCalledWith(channel);
  });
});
