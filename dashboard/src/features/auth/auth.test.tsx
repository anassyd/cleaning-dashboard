import type * as ApiModuleNs from '../../lib/api';
type ApiModule = typeof ApiModuleNs;
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_ID, fakeJwt } from '../../test/fixtures';
import { LocationProbe } from '../../test/render';
import { AuthProvider } from './AuthProvider';
import { LoginPage } from './LoginPage';
import { RequireAdmin } from './RequireAdmin';

const mocks = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
    signOut: vi.fn(),
    refreshSession: vi.fn(),
  },
  me: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({ supabase: { auth: mocks.auth } }));
vi.mock('../../lib/api', async (importOriginal) => ({
  ...(await importOriginal<ApiModule>()),
  api: { auth: { me: mocks.me } },
}));

type Listener = (event: string, session: unknown) => void;
let listener: Listener | null = null;

function sessionFor(appRole: string) {
  return { access_token: fakeJwt({ sub: ADMIN_ID, role: 'authenticated', app_role: appRole }), user: { id: ADMIN_ID } };
}

function renderApp(route: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAdmin />}>
              <Route path="/" element={<p>Admin home</p>} />
            </Route>
          </Routes>
        </AuthProvider>
        <LocationProbe />
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  listener = null;
  mocks.auth.getSession.mockResolvedValue({ data: { session: null } });
  mocks.auth.onAuthStateChange.mockImplementation((callback: Listener) => {
    listener = callback;
    return { data: { subscription: { unsubscribe: vi.fn() } } };
  });
  mocks.auth.signOut.mockImplementation(() => {
    listener?.('SIGNED_OUT', null);
    return Promise.resolve({ error: null });
  });
});

describe('admin-only guard', () => {
  it('lets an admin in after /auth/me confirms the role', async () => {
    mocks.auth.getSession.mockResolvedValue({ data: { session: sessionFor('admin') } });
    mocks.me.mockResolvedValue({ id: ADMIN_ID, email: 'admin@test', name: 'Ada Admin', role: 'admin', createdAt: '2026-12-01T00:00:00.000Z' });
    renderApp('/');
    expect(await screen.findByText('Admin home')).toBeTruthy();
    expect(mocks.auth.signOut).not.toHaveBeenCalled();
  });

  it('signs out a staff session, shows a toast and redirects to /login', async () => {
    mocks.auth.getSession.mockResolvedValue({ data: { session: sessionFor('staff') } });
    renderApp('/');
    expect(await screen.findAllByText('This dashboard is for administrators only.')).not.toHaveLength(0);
    expect(mocks.auth.signOut).toHaveBeenCalled();
    expect(mocks.me).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/login');
    });
    expect(screen.queryByText('Admin home')).toBeNull();
  });

  it('signs out when the claim says admin but /auth/me does not', async () => {
    mocks.auth.getSession.mockResolvedValue({ data: { session: sessionFor('admin') } });
    mocks.me.mockResolvedValue({ id: ADMIN_ID, email: 'x@test', name: 'X', role: 'staff', createdAt: '2026-12-01T00:00:00.000Z' });
    renderApp('/');
    await waitFor(() => {
      expect(mocks.auth.signOut).toHaveBeenCalled();
    });
    expect(screen.queryByText('Admin home')).toBeNull();
  });
});

describe('login page', () => {
  it('validates the form with the shared schema before calling Supabase', async () => {
    renderApp('/login');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeTruthy();
    expect(mocks.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('shows a generic error for wrong credentials', async () => {
    mocks.auth.signInWithPassword.mockResolvedValue({ data: { session: null }, error: { status: 400, message: 'Invalid login credentials' } });
    renderApp('/login');
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'Admin@Test.dev' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'wrong-password1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findAllByText('Invalid email or password.')).not.toHaveLength(0);
    expect(mocks.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'admin@test.dev', password: 'wrong-password1' });
  });

  it('rejects a staff account that signs in successfully', async () => {
    mocks.auth.signInWithPassword.mockImplementation(() => {
      listener?.('SIGNED_IN', sessionFor('staff'));
      return Promise.resolve({ data: {}, error: null });
    });
    renderApp('/login');
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'staff@test.dev' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Staff-Demo-2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findAllByText('This dashboard is for administrators only.')).not.toHaveLength(0);
    expect(mocks.auth.signOut).toHaveBeenCalled();
    expect(screen.getByTestId('location').textContent).toBe('/login');
  });
});
