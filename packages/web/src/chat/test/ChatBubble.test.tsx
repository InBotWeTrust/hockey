import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChatBubble } from '../components/ChatBubble.js';
import type { ChatMessageDTO } from '../api.js';

const baseMessage: ChatMessageDTO = {
  id: 'm1',
  chatId: 'c1',
  senderId: 'u1',
  senderDisplayName: 'Иван',
  senderAvatarUrl: null,
  content: 'привет',
  replyToId: null,
  isDeleted: false,
  createdAt: '2026-04-27T10:00:00.000Z',
  reactions: [],
};

function defaults() {
  return {
    message: baseMessage,
    isOwn: false,
    showAuthor: true,
    replyTo: null,
    onRequestActions: vi.fn(),
    onReact: vi.fn(),
  };
}

describe('ChatBubble — author tap', () => {
  it('shows both currency stars in yellow and preserves the message text', () => {
    const content = 'Дартс · по 20 ★ · банк 40 ★';
    render(<ChatBubble {...defaults()} message={{ ...baseMessage, content }} />);
    const stars = screen.getAllByText('★');
    expect(stars).toHaveLength(2);
    for (const star of stars) expect(star).toHaveStyle({ color: '#ffcb32' });
    expect(stars[0]!.parentElement?.textContent).toBe(content);
  });

  it('renders message time inside the bubble surface', () => {
    render(<ChatBubble {...defaults()} />);

    const expectedTime = new Date(baseMessage.createdAt).toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const time = screen.getByText(expectedTime);

    expect(time.closest('time')).not.toBeNull();
    expect(time.closest('.glass')).not.toBeNull();
    expect(time.closest('time')).toHaveStyle({ position: 'absolute' });
  });

  it('renders delivered and read indicators next to own message time', () => {
    const { rerender } = render(<ChatBubble {...defaults()} isOwn deliveryStatus="delivered" />);

    expect(screen.getByLabelText('Доставлено')).toBeInTheDocument();

    rerender(<ChatBubble {...defaults()} isOwn deliveryStatus="read" />);
    expect(screen.getByLabelText('Прочитано')).toBeInTheDocument();
    expect(screen.queryByLabelText('Доставлено')).toBeNull();
  });

  it('marks an own message with the dedicated dark bubble surface', () => {
    render(<ChatBubble {...defaults()} isOwn />);

    expect(screen.getByText('привет').closest('.glass-dark')).toHaveClass('chat-bubble--own');
  });

  it('renders own-message reply previews with a dark-bubble contrast tone', () => {
    render(
      <ChatBubble
        {...defaults()}
        isOwn
        message={{ ...baseMessage, replyToId: 'm0' }}
        replyTo={{ senderName: 'Собеседник', content: 'Открыл игру в Mi browser' }}
      />,
    );

    expect(screen.getByTestId('reply-preview')).toHaveStyle({
      color: 'var(--liquid-ink)',
    });
    expect(screen.getByText('Открыл игру в Mi browser')).toHaveStyle({
      color: 'var(--liquid-muted)',
    });
  });

  it('shows an edited marker for changed non-deleted messages', () => {
    render(<ChatBubble {...defaults()} message={{ ...baseMessage, isEdited: true }} />);
    expect(screen.getByText('изменено')).toBeInTheDocument();
  });

  it('preserves line breaks in message text', () => {
    render(<ChatBubble {...defaults()} message={{ ...baseMessage, content: 'Раз\nДва\nТри' }} />);

    const multilineText = Array.from(document.querySelectorAll('span')).find(
      (element) => element.textContent === 'Раз\nДва\nТри',
    );
    expect(multilineText).toHaveStyle({ whiteSpace: 'pre-wrap' });
  });

  it('renders a player for empty audio messages', () => {
    render(
      <ChatBubble
        {...defaults()}
        message={{
          ...baseMessage,
          content: '',
          metadata: {
            attachment: {
              type: 'voice',
              mimeType: 'audio/webm',
              url: '/uploads/voice.webm',
            },
          },
        }}
      />,
    );

    expect(screen.getByLabelText('Голосовое сообщение')).toHaveAttribute(
      'src',
      '/uploads/voice.webm',
    );
  });

  it('renders a file link for empty file messages', () => {
    render(
      <ChatBubble
        {...defaults()}
        message={{
          ...baseMessage,
          content: '',
          metadata: {
            attachments: [
              {
                type: 'file',
                fileName: 'report.pdf',
                url: '/uploads/report.pdf',
              },
            ],
          },
        }}
      />,
    );

    expect(screen.getByRole('link', { name: /report\.pdf/ })).toHaveAttribute(
      'href',
      '/uploads/report.pdf',
    );
  });

  it('renders the tournament action stored with an announcement', () => {
    render(
      <ChatBubble
        {...defaults()}
        message={{
          ...baseMessage,
          content: 'Регистрация открыта.',
          metadata: {
            type: 'tournament_announcement',
            action: {
              type: 'tournament',
              label: 'Перейти в турнир',
              url: '/?view=amateur&section=tournaments&tournament=cup-1&tab=overview&from=sections',
            },
          },
        }}
      />,
    );

    expect(screen.getByRole('link', { name: 'Перейти в турнир' })).toHaveAttribute(
      'href',
      '/?view=amateur&section=tournaments&tournament=cup-1&tab=overview&from=sections',
    );
  });

  it('clicking the author name calls onOpenProfile with sender info', () => {
    const onOpenProfile = vi.fn();
    render(<ChatBubble {...defaults()} onOpenProfile={onOpenProfile} />);
    const nameBtn = screen.getByRole('button', { name: 'Профиль: Иван' });
    fireEvent.click(nameBtn);
    expect(onOpenProfile).toHaveBeenCalledWith({
      userId: 'u1',
      displayName: 'Иван',
      avatarUrl: null,
    });
  });

  it('renders disabled author button when senderDisplayName is null', () => {
    render(
      <ChatBubble
        {...defaults()}
        message={{ ...baseMessage, senderDisplayName: null }}
        onOpenProfile={vi.fn()}
      />,
    );
    const btn = screen.getByRole('button', { name: 'Профиль: Участник' });
    expect(btn).toBeDisabled();
  });

  it('does not render author UI when isOwn=true', () => {
    render(<ChatBubble {...defaults()} isOwn onOpenProfile={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Профиль: Иван' })).toBeNull();
    expect(screen.queryByText('Иван')).toBeNull();
  });

  it('does not render author UI when showAuthor=false', () => {
    render(<ChatBubble {...defaults()} showAuthor={false} onOpenProfile={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Профиль: Иван' })).toBeNull();
    expect(screen.queryByText('Иван')).toBeNull();
  });

  it('opens image attachments through the chat image viewer callback', () => {
    const onOpenImage = vi.fn();
    render(
      <ChatBubble
        {...defaults()}
        onOpenImage={onOpenImage}
        message={{
          ...baseMessage,
          content: 'смотри',
          metadata: {
            attachments: [
              {
                id: 'att-1',
                url: 'https://cdn.example/photo.webp',
                kind: 'image',
                contentType: 'image/webp',
                size: 1234,
                originalName: 'photo.webp',
              },
            ],
          },
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Открыть изображение: photo.webp' }));

    expect(onOpenImage).toHaveBeenCalledWith({
      id: 'att-1',
      url: 'https://cdn.example/photo.webp',
      kind: 'image',
      contentType: 'image/webp',
      size: 1234,
      originalName: 'photo.webp',
    });
  });
});

it.each([
  [true, 0, 'Предложить ещё раз'],
  [false, 0, 'Предложить реванш'],
  [true, 1, 'Предложить реванш'],
  [false, 1, 'Предложить ещё раз'],
  [false, 'draw', 'Предложить ещё раз'],
] as const)('labels the duel action for the viewer (own=%s, winner=%s)', (isOwn, winner, label) => {
  const metadata = { type: 'bar_duel_result', playerA: 'u1', playerB: 'u2', winner, kind: 'darts', stars: 0 };
  render(<ChatBubble {...defaults()} isOwn={isOwn} message={{ ...baseMessage, metadata }} />);
  expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
});

it('starts the winner on a new line and keeps the prize together only in duel results', () => {
  const content = 'Бильярд · Победитель — Александр Орлов · +50 ★';
  const metadata = { type: 'bar_duel_result', playerA: 'u1', playerB: 'u2', winner: 0, kind: 'billiards', stars: 50 };
  const { container, rerender } = render(<ChatBubble {...defaults()} message={{ ...baseMessage, content, metadata }} />);
  expect(container.textContent).toContain('\nПобедитель — Александр Орлов');
  const prize = screen.getByText('★').parentElement!.parentElement!;
  expect(prize.textContent).toContain('+50 ★');
  expect(prize).toHaveStyle({ whiteSpace: 'nowrap' });
  rerender(<ChatBubble {...defaults()} message={{ ...baseMessage, content }} />);
  expect(container.textContent).toContain(content);
});
