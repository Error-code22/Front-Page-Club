import { createContext } from 'react';
import type { AuthContextValue } from '@/types/domain';

/**
 * Auth context (kept in its own module so tests can provide a mocked value
 * without mocking the whole provider, and so React Fast Refresh stays happy).
 */
export const AuthContext = createContext<AuthContextValue | null>(null);
