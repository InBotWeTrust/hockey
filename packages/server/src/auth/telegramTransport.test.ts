import { createServer } from 'node:http';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { createTelegramTransport } from './nativeTelegram.js';

it('routes both Telegram token and signing key requests through the configured tunnel', async () => {
  const targets: string[] = [];
  const server = createServer();
  server.on('connect', (req, socket) => {
    targets.push(req.url ?? '');
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing port');
    const transport = createTelegramTransport('http://127.0.0.1:' + address.port);
    try {
      await expect(transport.keys.reload()).rejects.toThrow();
      await expect(
        transport.fetcher('https://oauth.telegram.org/token', { method: 'POST' }),
      ).rejects.toThrow();
      expect(targets).toEqual(['oauth.telegram.org:443', 'oauth.telegram.org:443']);
    } finally {
      await transport.close();
    }
  } finally {
    server.close();
  }
});
