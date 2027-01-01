import { useEffect, useState } from 'react';

export function OpenKeeperHint({ owner, own }: { owner: string | undefined; own: boolean }) {
  const key = owner && 'hockey.open-keeper-hint.v1:' + owner;
  const [first, setFirst] = useState(() => {
    try {
      return !!key && !localStorage.getItem(key);
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!key || !first) return;
    try {
      localStorage.setItem(key, 'seen');
    } catch {
      /* Optional browser storage. */
    }
    if (own) setFirst(false);
  }, [first, key, own]);
  return (
    <p className="training-rink-hint" aria-live="polite">
      {own
        ? 'Тренируются и устают оба. Запас питания общий.'
        : first
          ? 'Сейчас тренируется только хоккеист. Выбери «Свой», чтобы вратарь тоже получал очки. Тогда устанут оба.'
          : 'Тренируется только хоккеист. Твой вратарь отдыхает.'}
    </p>
  );
}
