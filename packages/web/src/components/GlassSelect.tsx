import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

const optionHeight = 38;
const menuPadding = 6;
type MenuRect = { top?: number; bottom?: number; left: number; width: number; maxHeight: number };

export interface GlassSelectOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export function GlassSelect<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  buttonClassName,
}: {
  value: T;
  options: readonly GlassSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  buttonClassName?: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuRect, setMenuRect] = useState<MenuRect | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const listboxId = useId();
  const selected = options.find((option) => option.value === value) ?? options[0];
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === selected?.value),
  );

  function enabledIndexFrom(start: number, offset: 1 | -1): number {
    if (options.length === 0) return 0;
    for (let step = 1; step <= options.length; step += 1) {
      const index = (start + offset * step + options.length) % options.length;
      if (options[index]?.disabled !== true) return index;
    }
    return start;
  }

  function edgeEnabledIndex(edge: 'first' | 'last'): number {
    const indexes = edge === 'first'
      ? options.map((_, index) => index)
      : options.map((_, index) => index).reverse();
    return indexes.find((index) => options[index]?.disabled !== true) ?? selectedIndex;
  }

  function openMenu(index = selectedIndex): void {
    const bounded = Math.min(Math.max(index, 0), Math.max(options.length - 1, 0));
    setActiveIndex(options[bounded]?.disabled === true ? enabledIndexFrom(bounded, 1) : bounded);
    setOpen(true);
  }

  function selectActiveOption(): void {
    const option = options[activeIndex];
    if (option === undefined || option.disabled === true) return;
    onChange(option.value);
    setOpen(false);
    buttonRef.current?.focus();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
      }
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openMenu(selectedIndex);
        return;
      }
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((current) => enabledIndexFrom(current, offset));
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const nextIndex = edgeEnabledIndex(event.key === 'Home' ? 'first' : 'last');
      if (!open) openMenu(nextIndex);
      else setActiveIndex(nextIndex);
      return;
    }
    if (open && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      selectActiveOption();
    }
  }

  function updateMenuRect(): void {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const gap = 6;
    const edge = 12;
    const above = rect.top - gap - edge;
    const below = window.innerHeight - rect.bottom - gap - edge;
    const height = Math.min(280, options.length * optionHeight + 2 * (menuPadding + 1));
    const upward = below < height && above > below;
    setMenuRect({
      ...(upward ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }),
      maxHeight: Math.max(0, Math.min(280, upward ? above : below)),
      left: rect.left,
      width: rect.width,
    });
  }

  useEffect(() => {
    if (!open) return undefined;
    updateMenuRect();

    function onPointerDown(event: PointerEvent): void {
      const target = event.target as Node;
      if (
        !ref.current?.contains(target) &&
        !(target instanceof Element && target.closest('[data-glass-select-menu="true"]'))
      ) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') setOpen(false);
    }

    function onViewportChange(): void {
      updateMenuRect();
    }

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, options.length]);

  return (
    <div ref={ref} style={{ position: 'relative', minWidth: 0 }}>
      <button
        ref={buttonRef}
        className={buttonClassName}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={open ? `${listboxId}-option-${activeIndex}` : undefined}
        onKeyDown={handleKeyDown}
        onClick={() => {
          if (open) setOpen(false);
          else openMenu();
        }}
        style={{
          width: '100%',
          minWidth: 0,
          height: 44,
          borderRadius: 14,
          border:
            '1px solid var(--glass-select-border, rgba(255, 255, 255, 0.72))',
          background: 'var(--glass-select-background, rgba(255, 255, 255, 0.52))',
          color: 'var(--ink)',
          padding: '0 10px 0 12px',
          font: 'inherit',
          fontSize: 13,
          fontWeight: 800,
          outline: 'none',
          boxShadow:
            'var(--glass-select-shadow, inset 0 1px 0 rgba(255, 255, 255, 0.72))',
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) 18px',
          alignItems: 'center',
          gap: 6,
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selected?.label ?? '-'}
        </span>
        <ChevronDown
          size={16}
          style={{
            transition: 'transform 140ms ease',
            transform: open ? 'rotate(180deg)' : 'none',
          }}
        />
      </button>

      {open &&
        menuRect !== null &&
        createPortal(
          <GlassSelectMenu
            ariaLabel={ariaLabel}
            id={listboxId}
            rect={menuRect}
            options={options}
            value={value}
            activeIndex={activeIndex}
            onActiveIndexChange={setActiveIndex}
            onSelect={(nextValue) => {
              onChange(nextValue);
              setOpen(false);
            }}
          />,
          document.body,
        )}
    </div>
  );
}

function GlassSelectMenu<T extends string>({
  ariaLabel,
  id,
  rect,
  options,
  value,
  activeIndex,
  onActiveIndexChange,
  onSelect,
}: {
  ariaLabel: string;
  id: string;
  rect: MenuRect;
  options: readonly GlassSelectOption<T>[];
  value: T;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onSelect: (value: T) => void;
}): JSX.Element {
  const activeOptionRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeOptionRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex]);

  return (
    <div
      id={id}
      role="listbox"
      aria-label={ariaLabel}
      data-glass-select-menu="true"
      style={{
        position: 'fixed',
        zIndex: 3000,
        ...rect,
        overflowY: 'auto',
        borderRadius: 18,
        padding: menuPadding,
        background: 'var(--liquid-modal-bg)',
        border: '1px solid var(--liquid-border)',
        boxShadow: 'var(--liquid-modal-shadow)',
        backdropFilter: 'var(--liquid-modal-blur)',
        WebkitBackdropFilter: 'var(--liquid-modal-blur)',
      }}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        const active = index === activeIndex;
        const disabled = option.disabled === true;
        return (
          <button
            key={option.value}
            ref={active ? activeOptionRef : undefined}
            id={`${id}-option-${index}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={selected}
            aria-disabled={disabled}
            data-active={active ? 'true' : 'false'}
            onMouseMove={() => {
              if (!disabled) onActiveIndexChange(index);
            }}
            onClick={() => {
              if (!disabled) onSelect(option.value);
            }}
            style={{
              width: '100%',
              minWidth: 0,
              height: optionHeight,
              border: 'none',
              borderRadius: 12,
              background: active ? 'var(--liquid-inset-bg)' : 'transparent',
              color: disabled ? 'var(--liquid-muted-soft)' : 'var(--liquid-ink)',
              padding: '0 10px',
              display: 'grid',
              gridTemplateColumns: '18px minmax(0, 1fr)',
              alignItems: 'center',
              gap: 8,
              font: 'inherit',
              fontSize: 13,
              fontWeight: 850,
              textAlign: 'left',
              cursor: disabled ? 'not-allowed' : 'pointer',
            }}
          >
            {selected ? <Check size={16} /> : <span />}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
