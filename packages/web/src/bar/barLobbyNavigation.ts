import type {BarGameId} from '@hockey/game-core';
export type OnlineBarGame=BarGameId|'cards';
export function onlineBarGame(value:string|null):OnlineBarGame {
 return value==='darts'||value==='billiards'||value==='checkers'||value==='ochko'||value==='armwrestling'||value==='battleship'?value:'cards';
}
export const barLobbyPath=(kind:string|null)=>`/bar?onlineGame=${onlineBarGame(kind)}`;

export const GAME_CHOICES = [
  { id: 'cards', label: 'Карты' },
  { id: 'darts', label: 'Дартс' },
  { id: 'billiards', label: 'Бильярд' },
  { id: 'checkers', label: 'Шашки' },
  { id: 'ochko', label: 'Очко' },
  { id: 'armwrestling', label: 'Армрестлинг' },
  { id: 'battleship', label: 'Морской бой' },
] satisfies Array<{ id: BarGameId | 'cards'; label: string }>;
