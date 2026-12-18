import { useState } from 'react';
import { supabase } from '../lib/supabase';

export function usePhoneVerification() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeSent, setCodeSent] = useState(false);

  async function withTimeout<T>(promise: Promise<T>, ms: number, msg: string): Promise<T> {
    let timeout: ReturnType<typeof setTimeout>;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error(msg)), ms);
        }),
      ]);
    } finally {
      clearTimeout(timeout!);
    }
  }

  async function sendOTP(phone: string) {
    setLoading(true);
    setError(null);
    try {
      const { data, error: otpError } = await withTimeout(
        supabase.auth.updateUser({ phone }),
        10000,
        'Request timed out. Check your connection.'
      );
      if (otpError) throw otpError;

      const confirmedPhone = data.user?.phone?.replace(/\D/g, '');
      if (data.user?.phone_confirmed_at && confirmedPhone === phone.replace(/\D/g, '')) {
        setCodeSent(false);
        return 'verified';
      }

      setCodeSent(true);
      return 'sent';
    } catch (err: any) {
      setError(err.message ?? 'Failed to send OTP');
      return false;
    } finally {
      setLoading(false);
    }
  }

  async function verifyOTP(phone: string, token: string) {
    setLoading(true);
    setError(null);
    try {
      const { error: verifyError } = await withTimeout(
        supabase.auth.verifyOtp({ phone, token, type: 'phone_change' }),
        10000,
        'Request timed out. Check your connection.'
      );
      if (verifyError) throw verifyError;
      return true;
    } catch (err: any) {
      setError(err.message ?? 'Invalid OTP');
      return false;
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setCodeSent(false);
    setError(null);
  }

  return { sendOTP, verifyOTP, loading, error, codeSent, reset };
}
