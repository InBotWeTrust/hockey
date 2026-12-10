import { render, screen, fireEvent, act } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { emptyPoolReactions } from '@hockey/game-core';
import { PoolReactionButton, PoolReactionBubble } from './PoolReactions.js';
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.setSystemTime(10000);
});
afterEach(() => {
  vi.useRealTimers();
});
it('sends the default on tap, opens ten choices on hold and suppresses the release click', async () => {
  const send = vi.fn().mockResolvedValue(undefined);
  render(
    <PoolReactionButton
      owner="a"
      state={{ ...emptyPoolReactions(), serverNow: 10000 }}
      player={0}
      onSend={send}
    />,
  );
  const button = screen.getByRole('button', { name: /Отправить реакцию/ });
  fireEvent.pointerDown(button);
  act(() => vi.advanceTimersByTime(500));
  fireEvent.pointerUp(button);
  fireEvent.click(button);
  expect(send).not.toHaveBeenCalled();
  expect(screen.getAllByRole('menuitem')).toHaveLength(10);
  expect(screen.queryByText(/Осталось .*из 2 за ход/)).toBeNull();
  await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: 'Реакция 🎯' })));
  expect(send).toHaveBeenCalledWith('🎯');
  expect(button).toHaveTextContent('🎯');
});
it('shows remaining allowance and permits choosing but not sending while cooling down', async () => {
  const state = {
    ...emptyPoolReactions(),
    used: [1, 0] as [number, number],
    lastAt: [10000, null] as [number, null],
    serverNow: 10000,
  };
  const send = vi.fn();
  render(<PoolReactionButton owner="a" state={state} player={0} onSend={send} />);
  const button = screen.getByRole('button', { name: /Отправить реакцию/ });
  expect(button).toHaveTextContent('1');
  fireEvent.click(button);
  expect(send).not.toHaveBeenCalled();
  fireEvent.pointerDown(button);
  act(() => vi.advanceTimersByTime(500));
  fireEvent.pointerUp(button);
  await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: 'Реакция 😡' })));
  expect(button).toHaveTextContent('😡');
  expect(send).not.toHaveBeenCalled();
});
it('shows the senders recent emoji then removes it without replaying on polls', () => {
  const event = { id: 'a', actor: 1 as const, emoji: '👍' as const, at: 10000 };
  const view = render(<PoolReactionBubble event={event} serverNow={10000} />);
  expect(screen.getByText('👍')).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(3000));
  expect(screen.queryByText('👍')).toBeNull();
  view.rerender(<PoolReactionBubble event={event} serverNow={13500} />);
  expect(screen.queryByText('👍')).toBeNull();
});

it('sends one default tap and remembers the chosen emoji per profile', async () => {
  const send = vi.fn().mockResolvedValue(undefined);
  const state = { ...emptyPoolReactions(), serverNow: 10000 };
  const view = render(<PoolReactionButton owner="a" state={state} player={0} onSend={send} />);
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Отправить реакцию 👍' })),
  );
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('👍');
  view.rerender(
    <PoolReactionButton owner="a" state={{ ...state, used: [2, 0] }} player={0} onSend={send} />,
  );
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Отправить реакцию 👍' })),
  );
  expect(send).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Отправить реакцию 👍' })).toHaveTextContent('0');
});
