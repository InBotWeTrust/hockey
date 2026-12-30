export function PreferenceToggle({
  label,
  hint,
  checked,
  disabled,
  onToggle,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-no-drag-scroll="true"
      disabled={disabled}
      onClick={onToggle}
      style={{
        width: '100%',
        minHeight: 58,
        padding: '10px 12px',
        border: '1px solid rgba(255,255,255,0.7)',
        borderRadius: 16,
        background: 'var(--liquid-inset-bg)',
        color: 'var(--ink)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        textAlign: 'left',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.62 : 1,
        outline: 'none',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <span style={{ fontSize: 14, fontWeight: 800, lineHeight: 1.15 }}>{label}</span>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', lineHeight: 1.2 }}>
          {hint}
        </span>
      </span>
      <span
        aria-hidden="true"
        style={{
          width: 44,
          height: 26,
          borderRadius: 999,
          padding: 3,
          background: checked ? 'var(--liquid-selected-bg)' : 'rgba(100, 116, 139, 0.28)',
          display: 'flex',
          justifyContent: checked ? 'flex-end' : 'flex-start',
          alignItems: 'center',
          flexShrink: 0,
          transition: 'background 0.15s',
        }}
      >
        <span
          style={{
            width: 20,
            height: 20,
            borderRadius: 999,
            background: 'var(--liquid-inset-bg)',
            boxShadow: '0 2px 8px rgba(15, 23, 42, 0.24)',
          }}
        />
      </span>
    </button>
  );
}
