import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const css = readFileSync('src/app/light-theme.css', 'utf8');
it('lets semantic icon colors inherit instead of forcing all icons black', () => {
  expect(css).not.toMatch(/\[data-theme='light'\] svg\.lucide\s*\{/);
});
it('uses theme-aware cube foregrounds instead of fixed white text', () => {
  const source = readFileSync('src/city/GameHub.tsx', 'utf8');
  expect(source).toContain('var(--arena-cube-ink, #f7feff)');
  expect(source).toContain('var(--arena-cube-copy, rgba(234, 246, 255, 0.9))');
});

it('keeps neutral glass overrides off historical light surfaces', () => {
  const style = document.createElement('style');
  style.textContent = readFileSync('src/app/liquid-glass.css', 'utf8');
  document.head.append(style);
  document.documentElement.dataset.theme = 'light';
  document.body.innerHTML = `<main class="app-shell app-shell--unified-glass"><div class="modal-card"><div class="glass"></div><div class="daily-result-modal__period"></div></div><div class="glass-dark chat-reading-surface chat-bubble--own"></div></main>`;
  const leaks: string[] = [];
  const visit = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSStyleRule) {
        if (rule.selectorText.includes('.chat-bubble--own') && document.querySelector(rule.selectorText)) leaks.push(rule.selectorText);
      } else if ('cssRules' in rule && rule.type !== 7) {
        visit((rule as CSSGroupingRule).cssRules);
      }
    }
  };
  visit(style.sheet!.cssRules);
  style.remove();
  expect(leaks).toEqual([]);
  document.body.innerHTML = '';
  delete document.documentElement.dataset.theme;
});

it('increases light card opacity only in the Android shell', () => {
  const style = document.createElement('style');
  style.textContent = readFileSync('src/app/classic-light-theme.css', 'utf8');
  const root = document.documentElement;
  const shell = document.createElement('div');
  shell.className = 'app-shell app-shell--unified-glass';
  document.head.append(style);
  document.body.append(shell);
  try {
    root.dataset.theme = 'light';
    const color = () => getComputedStyle(root).getPropertyValue('--liquid-card-bg').trim();
    const surface = () => getComputedStyle(shell).getPropertyValue('--surface-card-bg').trim();
    for (const mode of ['app-standalone', 'app-telegram', 'app-ios-standalone']) {
      root.classList.add(mode);
      expect(color()).toBe('rgba(226, 233, 241, 0.64)');
      expect(surface()).toBe(color());
      root.classList.remove(mode);
    }
    root.classList.add('app-native-android');
    expect(color()).toBe('rgba(226, 233, 241, 0.87)');
    expect(surface()).toBe('var(--liquid-card-bg)');
    root.dataset.theme = 'dark';
    expect(color()).toBe('');
    expect(surface()).toBe('');
  } finally {
    root.classList.remove('app-native-android', 'app-standalone', 'app-telegram', 'app-ios-standalone');
    delete root.dataset.theme;
    shell.remove();
    style.remove();
  }
});
