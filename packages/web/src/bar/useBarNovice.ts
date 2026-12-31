import { GAME_CHOICES } from './barLobbyNavigation.js';
import { useEffect, useState } from 'react';
import { useAuthStore } from '../auth/authStore.js';
import { fetchBarLayout } from './layoutApi.js';
export const isRestrictedBarGame = (kind: string) =>
  ['cards', 'durak', 'checkers', 'battleship'].includes(kind);
const noviceGames = GAME_CHOICES.filter(({ id }) => !isRestrictedBarGame(id));
export const availableBarGames = (novice: boolean) => novice ? noviceGames : GAME_CHOICES;

export function useBarNovice(enabled = true): boolean {
  const user = useAuthStore((s) => s.user?.id);
  const [access, setAccess] = useState<{ user: string | undefined; novice: boolean } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void fetchBarLayout()
      .then((snapshot) => {
        if (alive) setAccess({ user, novice: snapshot.novice !== false });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [enabled, user]);
  return access?.user === user ? (access?.novice ?? true) : true;
}
