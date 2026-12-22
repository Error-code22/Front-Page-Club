import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AuthContextValue, CachedProfile } from '@/types/domain';
import { AuthContext } from './context';
import { RequireRole } from './RequireRole';

function makeAuthValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    status: 'signed_out',
    profile: null,
    role: null,
    isManager: false,
    isOwner: false,
    locked: false,
    notice: null,
    clearNotice: () => {},
    signIn: async () => ({ error: null }),
    signOut: async () => {},
    refreshProfile: async () => {},
    unlock: async () => ({ ok: true }),
    ...overrides,
  };
}

function profileWithRole(role: CachedProfile['role']): CachedProfile {
  return {
    userId: 'user-1',
    role,
    fullName: 'Test User',
    email: 'user@example.com',
    isActive: true,
    notifyLowStock: false,
  };
}

function signedInAs(role: CachedProfile['role']): AuthContextValue {
  return makeAuthValue({
    status: 'signed_in',
    profile: profileWithRole(role),
    role,
    isManager: role === 'owner' || role === 'manager',
    isOwner: role === 'owner',
  });
}

function LoginProbe() {
  const location = useLocation();
  const state = location.state as { from?: string } | null;
  return <div>LOGIN PAGE from={state?.from ?? 'none'}</div>;
}

describe('RequireRole', () => {
  it('shows the loading splash while auth is loading and hides protected content', () => {
    render(
      <MemoryRouter>
        <AuthContext.Provider value={makeAuthValue({ status: 'loading' })}>
          <RequireRole roles={['owner']}>
            <div>secret</div>
          </RequireRole>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Front Page Club' })).toBeInTheDocument();
    expect(screen.queryByText('secret')).not.toBeInTheDocument();
  });

  it('redirects signed-out users to /login and remembers the target path', () => {
    render(
      <MemoryRouter initialEntries={['/stock/restock']}>
        <AuthContext.Provider value={makeAuthValue({ status: 'signed_out' })}>
          <Routes>
            <Route path="/login" element={<LoginProbe />} />
            <Route
              path="/stock/restock"
              element={
                <RequireRole roles={['owner']}>
                  <div>secret</div>
                </RequireRole>
              }
            />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText('LOGIN PAGE from=/stock/restock')).toBeInTheDocument();
    expect(screen.queryByText('secret')).not.toBeInTheDocument();
  });

  it('blocks a signed-in user whose role is not allowed with a friendly message', () => {
    render(
      <MemoryRouter>
        <AuthContext.Provider value={signedInAs('cashier')}>
          <RequireRole roles={['owner']}>
            <div>secret</div>
          </RequireRole>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText("You don't have access to this page.")).toBeInTheDocument();
    expect(screen.getByText(/Your role \(cashier\) can.t open this screen\./)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Go to Sell' });
    expect(link).toHaveAttribute('href', '/');
    expect(link).toHaveClass('min-h-tap');
    expect(screen.queryByText('secret')).not.toBeInTheDocument();
  });

  it('blocks a manager from an owner-only page', () => {
    render(
      <MemoryRouter>
        <AuthContext.Provider value={signedInAs('manager')}>
          <RequireRole roles={['owner']}>
            <div>secret</div>
          </RequireRole>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText("You don't have access to this page.")).toBeInTheDocument();
    expect(screen.queryByText('secret')).not.toBeInTheDocument();
  });

  it('renders children for an allowed role', () => {
    render(
      <MemoryRouter>
        <AuthContext.Provider value={signedInAs('owner')}>
          <RequireRole roles={['owner']}>
            <div>secret</div>
          </RequireRole>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText('secret')).toBeInTheDocument();
    expect(screen.queryByText("You don't have access to this page.")).not.toBeInTheDocument();
  });

  it('renders children when the role is one of several allowed roles', () => {
    render(
      <MemoryRouter>
        <AuthContext.Provider value={signedInAs('manager')}>
          <RequireRole roles={['manager', 'owner']}>
            <div>secret</div>
          </RequireRole>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText('secret')).toBeInTheDocument();
  });
});
