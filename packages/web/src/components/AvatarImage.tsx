import { useQuery } from '@tanstack/react-query';
import type { ComponentPropsWithoutRef } from 'react';
import { apiFetch } from '../api/apiFetch.js';
import { getApiBaseUrl } from '../platform/runtime.js';

type ImageProps = ComponentPropsWithoutRef<'img'>;

function TelegramAvatar({ src, ...props }: ImageProps & { src: string }) {
  const { data, isError } = useQuery({
    queryKey: ['telegram-avatar', src],
    queryFn: async () => {
      const result = await apiFetch<{ photo: string }>('/avatars/telegram', {
        method: 'POST',
        body: JSON.stringify({ url: src }),
      });
      return result.photo;
    },
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  return <img {...props} referrerPolicy="no-referrer" src={data ?? (isError ? src : undefined)} />;
}

export function AvatarImage({ src, ...props }: ImageProps) {
  if (src?.startsWith('https://t.me/i/userpic/')) {
    return <TelegramAvatar {...props} src={src} />;
  }
  const url = src?.startsWith('/api/media/') ? getApiBaseUrl() + src.slice(4) : src;
  return <img {...props} src={url} />;
}
