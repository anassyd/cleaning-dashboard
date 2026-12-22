import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/lib/api/api-error';
import { useSessionStore } from '@/lib/stores';
import { Providers } from '@/test-utils';
import { LoginScreen } from './AuthScreens';
import { AdminAccountError } from './session-manager';

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

function renderLogin(login: jest.Mock) {
  return render(
    <Providers services={{ session: { login } as never }}>
      <LoginScreen />
    </Providers>,
  );
}

describe('LoginScreen', () => {
  beforeEach(() => {
    useSessionStore.setState({ status: 'signedOut', user: null, notice: null });
  });

  it('validates the fields with the shared schema before calling the API', async () => {
    const login = jest.fn();
    await renderLogin(login);
    await fireEvent.press(screen.getByTestId('login-submit'));
    expect(await screen.findByText('Invalid email address')).toBeTruthy();
    expect(login).not.toHaveBeenCalled();
  });

  it('shows "Invalid email or password" on a 401, and keeps the form usable', async () => {
    const login = jest.fn().mockRejectedValue(new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.'));
    await renderLogin(login);
    await fireEvent.changeText(screen.getByTestId('login-email'), 'staff@cleaningplan.test');
    await fireEvent.changeText(screen.getByTestId('login-password'), 'wrong');
    await fireEvent.press(screen.getByTestId('login-submit'));
    expect(await screen.findByText('Invalid email or password.')).toBeTruthy();
    expect(login).toHaveBeenCalledWith('staff@cleaningplan.test', 'wrong');
  });

  it('explains when there is no connection', async () => {
    const login = jest.fn().mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    await renderLogin(login);
    await fireEvent.changeText(screen.getByTestId('login-email'), 'staff@cleaningplan.test');
    await fireEvent.changeText(screen.getByTestId('login-password'), 'x');
    await fireEvent.press(screen.getByTestId('login-submit'));
    expect(await screen.findByText('No connection. Check your internet and try again.')).toBeTruthy();
  });

  it('tells an admin to use the web dashboard (Q-26)', async () => {
    const login = jest.fn().mockRejectedValue(new AdminAccountError());
    await renderLogin(login);
    await fireEvent.changeText(screen.getByTestId('login-email'), 'admin@cleaningplan.test');
    await fireEvent.changeText(screen.getByTestId('login-password'), 'x');
    await fireEvent.press(screen.getByTestId('login-submit'));
    expect(await screen.findByText('This app is for cleaning staff. Please use the web dashboard.')).toBeTruthy();
  });

  it('says why the user was signed out after the session ended', async () => {
    useSessionStore.setState({ status: 'signedOut', user: null, notice: 'expired' });
    await renderLogin(jest.fn());
    await waitFor(() => {
      expect(screen.getByText('Session ended')).toBeTruthy();
    });
  });
});
