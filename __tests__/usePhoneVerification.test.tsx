import React from 'react';
import { act, create } from 'react-test-renderer';
import { usePhoneVerification } from '../src/hooks/usePhoneVerification';
import { supabase } from '../src/lib/supabase';

jest.mock('../src/lib/supabase', () => ({
  supabase: {
    auth: { updateUser: jest.fn(), verifyOtp: jest.fn() },
  },
}));

const updateUserMock = supabase.auth.updateUser as jest.Mock;

describe('phone verification service failures', () => {
  beforeEach(() => jest.clearAllMocks());

  function renderHook() {
    let current!: ReturnType<typeof usePhoneVerification>;
    function Harness() {
      current = usePhoneVerification();
      return null;
    }
    act(() => {
      create(<Harness />);
    });
    return () => current;
  }

  it('reports a failed phone update without advancing the caller', async () => {
    updateUserMock.mockResolvedValue({ error: { message: 'SMS provider unavailable' } });
    const getHook = renderHook();
    let result: string | boolean | undefined;

    await act(async () => {
      result = await getHook().sendOTP('+15550000000');
    });

    expect(result).toBe(false);
    expect(getHook().codeSent).toBe(false);
    expect(getHook().error).toBe('SMS provider unavailable');
    expect(getHook().loading).toBe(false);
  });

  it('returns OTP-required only after the service accepts the phone update', async () => {
    updateUserMock.mockResolvedValue({
      data: { user: { phone: '15550000000', phone_confirmed_at: null } },
      error: null,
    });
    const getHook = renderHook();
    let result: string | boolean | undefined;

    await act(async () => {
      result = await getHook().sendOTP('+15550000000');
    });

    expect(result).toBe('sent');
    expect(getHook().codeSent).toBe(true);
    expect(getHook().error).toBeNull();
  });

  it('skips OTP when the auth service has already confirmed the phone', async () => {
    updateUserMock.mockResolvedValue({
      data: { user: { phone: '15550000000', phone_confirmed_at: '2026-12-18T00:00:00Z' } },
      error: null,
    });
    const getHook = renderHook();
    let result: string | boolean | undefined;

    await act(async () => {
      result = await getHook().sendOTP('15550000000');
    });

    expect(result).toBe('verified');
    expect(getHook().codeSent).toBe(false);
    expect(getHook().error).toBeNull();
  });
});
