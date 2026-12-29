import type { Pool, PoolClient } from 'pg';
import { AppError } from '../plugins/errors.js';
export const amateurBarGames = new Set(['checkers', 'battleship', 'durak', 'cards']);
export async function assertBarGameAccess(
  db: Pool | PoolClient,
  user: string,
  kind: string,
  role: 'player' | 'recipient' = 'player',
): Promise<void> {
  if (!amateurBarGames.has(kind)) return;
  const result = await db.query<{ allowed: boolean }>(
    'select (amateur_onboarding_completed or amateur_access_preserved) as allowed from users where id=$1',
    [user],
  );
  if (role === 'recipient' && !result.rows[0])
    throw new AppError('not_found', 'Игрок не найден.', 404);
  if (result.rows[0]?.allowed !== true)
    throw new AppError(
      role === 'recipient' ? 'bar_recipient_game_locked' : 'bar_game_unavailable',
      role === 'recipient'
        ? 'Приглашение не отправлено. Игра откроется сопернику, когда он получит статус «Любитель».'
        : 'Доступно со статуса «Любитель»',
      403,
    );
}
