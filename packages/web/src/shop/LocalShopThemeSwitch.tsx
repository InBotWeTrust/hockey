import { setTheme, useThemePreference } from '../app/theme.js';
/** Development-only controls for reviewing the real shop in both themes. */
export function LocalShopThemeSwitch(): JSX.Element {
  const theme = useThemePreference();
  return (
    <div
      className="glass"
      role="group"
      aria-label="Тема локального магазина"
      style={{
        display: 'flex',
        gap: 8,
        alignItems: 'center',
        padding: '8px',
        borderRadius: 18,
        flexWrap: 'wrap',
      }}
    >
      <span style={{ fontSize: 11, color: 'var(--muted)' }}>Локальный просмотр</span>
      {(['light', 'dark'] as const).map((value) => (
        <button
          key={value}
          type="button"
          className="btn btn--ghost"
          style={{ fontSize: 11, minHeight: 30, padding: '4px 10px' }}
          aria-pressed={theme === value}
          onClick={() => setTheme(value)}
        >
          {value === 'light' ? 'Светлая' : 'Тёмная'}
        </button>
      ))}
    </div>
  );
}
