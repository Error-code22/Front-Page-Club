import { useContext } from 'react';
import type { AuthContextValue } from '@/types/domain';
import { AuthContext } from './context';

/** Access the auth context. Must be called inside <AuthProvider>. */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
