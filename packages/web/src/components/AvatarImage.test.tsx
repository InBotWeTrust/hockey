import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { UserAvatar } from '../chat/components/UserAvatar.js';

const upload = '/api/media/22222222-2222-4222-8222-222222222222?t=signed';
const telegram = 'https://t.me/i/userpic/320/sample.jpg';
afterEach(() => { vi.unstubAllGlobals(); });

it('loads signed images from production on Android and retries when the avatar changes', () => {
  vi.stubGlobal('__HOCKEY_NATIVE__', { platform: 'android' });
  const image = (url: string) => <UserAvatar name="A" avatarUrl={url} size={40} />;
  const view = render(image(upload));
  const img = view.container.querySelector('img')!;
  expect(img.src).toBe('https://ultimatehockey.ru' + upload);
  fireEvent.error(img);
  expect(view.container.querySelector('img')).toBeNull();
  for (const url of ['https://vk.example/photo', 'blob:preview', '/sprites/avatar.png']) {
    view.rerender(image(url));
    expect(view.container.querySelector('img')).toHaveAttribute('src', url);
  }
  vi.unstubAllGlobals();
  view.rerender(image(upload));
  expect(view.container.querySelector('img')).toHaveAttribute('src', upload);
});

it.each([200, 503])(
  'shares the Telegram request and uses the original URL only on failure (%s)',
  async (status) => {
    const photo = 'data:image/webp;base64,AAAA';
    const fetcher = vi.fn(async () => Response.json({ photo }, { status }));
    vi.stubGlobal('fetch', fetcher);
    const client = new QueryClient();
    const view = render(
      <QueryClientProvider client={client}>
        {[1, 2].map((n) => (
          <UserAvatar key={n} name="A" avatarUrl={telegram} size={40} />
        ))}
      </QueryClientProvider>,
    );
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(fetcher).toHaveBeenCalledWith(
      '/api/avatars/telegram',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ url: telegram }),
      }),
    );
    await waitFor(() =>
      expect(Array.from(view.container.querySelectorAll('img'), (e) => e.src)).toEqual(
        Array(2).fill(status === 200 ? photo : telegram),
      ),
    );
    client.clear();
  },
);
