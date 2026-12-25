import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../auth/authStore.js';
import { AndroidReleaseAccess } from './AndroidReleaseAccess.js';

function setRole(role?: 'player' | 'admin'): void {
  act(() => {
    useAuthStore.getState().setSession({
      accessToken: 'access',
      refreshToken: 'refresh',
      user: { id: 'user-1', displayName: 'Игрок', ...(role === undefined ? {} : { role }) },
    });
  });
}

describe('AndroidReleaseAccess', () => {
  afterEach(() => {
    act(() => useAuthStore.getState().clearSession());
  });

  it.each(['player', 'admin'] as const)('shows Android release controls for %s', (role) => {
    setRole(role);
    render(
      <AndroidReleaseAccess>
        <div>Android release</div>
      </AndroidReleaseAccess>,
    );
    expect(screen.getByText('Android release')).toBeInTheDocument();
  });

  it('hides controls without a role', () => {
    setRole();
    render(
      <AndroidReleaseAccess>
        <div>Android release</div>
      </AndroidReleaseAccess>,
    );
    expect(screen.queryByText('Android release')).not.toBeInTheDocument();
  });
});
