export interface ChatSheetHeight {
  height: number;
  compactHeight: number;
}
const DEFAULT_HEIGHT: ChatSheetHeight = { height: 0.75, compactHeight: 0.75 };
const keyFor = (owner?: string) => `chat-sheet-height-v1:${owner ?? 'anonymous'}`;
export function clampChatSheetHeight(height: number): number {
  return Number.isFinite(height) ? Math.max(1 / 3, Math.min(1, height)) : 0.75;
}
export function readChatSheetHeight(owner?: string, initialHeight = DEFAULT_HEIGHT.height): ChatSheetHeight {
  const height = clampChatSheetHeight(initialHeight);
  const fallback = { height, compactHeight: height };
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(owner)) ?? 'null');
    if (!saved || !Number.isFinite(saved.height) || !Number.isFinite(saved.compactHeight))
      return fallback;
    return {
      height: clampChatSheetHeight(saved.height),
      compactHeight: saved.compactHeight < 1 ? clampChatSheetHeight(saved.compactHeight) : height,
    };
  } catch {
    return fallback;
  }
}
export function withChatSheetHeight(previous: ChatSheetHeight, height: number): ChatSheetHeight {
  const next = clampChatSheetHeight(height);
  return { height: next, compactHeight: next < 1 ? next : previous.compactHeight };
}
export function saveChatSheetHeight(owner: string | undefined, height: ChatSheetHeight): void {
  try {
    localStorage.setItem(keyFor(owner), JSON.stringify(height));
  } catch {
    /* Persistence is optional. */
  }
}
