const progressFormat = new Intl.NumberFormat('ru-RU');

export function formatAchievementProgress(value: number): string {
  return progressFormat.format(Math.floor(value)).replaceAll('\u00a0', ' ');
}
