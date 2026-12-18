import { applyNumberPadKey } from './numberPadLogic';
import { cn } from './cn';

export interface NumberPadProps {
  value: string;
  onChange: (next: string) => void;
  allowDecimal?: boolean;
  maxLength?: number;
  className?: string;
  onEnter?: () => void;
}

const KEYS: Array<{ key: string; label: string; destructive?: boolean }> = [
  { key: '1', label: '1' },
  { key: '2', label: '2' },
  { key: '3', label: '3' },
  { key: '4', label: '4' },
  { key: '5', label: '5' },
  { key: '6', label: '6' },
  { key: '7', label: '7' },
  { key: '8', label: '8' },
  { key: '9', label: '9' },
  { key: '00', label: '00' },
  { key: '0', label: '0' },
  { key: '.', label: '.' },
  { key: 'BACKSPACE', label: '⌫', destructive: true },
  { key: 'C', label: 'C', destructive: true },
];

export function NumberPad({
  value,
  onChange,
  allowDecimal = true,
  maxLength,
  className,
}: NumberPadProps): JSX.Element {
  const handleKey = (key: string) => {
    const next = applyNumberPadKey(value, key, { allowDecimal, maxLength });
    if (next !== value) onChange(next);
  };

  return (
    <div className={cn('grid grid-cols-3 gap-2', className)}>
      {KEYS.map((k) => (
        <button
          key={k.key}
          type="button"
          onClick={() => handleKey(k.key)}
          className={cn(
            'min-h-tap rounded-xl border border-white/10 flex items-center justify-center font-semibold text-xl active:scale-95',
            k.destructive ? 'bg-red/10 text-danger' : 'bg-surface-2 text-fg',
          )}
          aria-label={
            k.key === 'BACKSPACE' ? 'Backspace' : k.key === 'C' ? 'Clear' : k.label
          }
        >
          {k.label}
        </button>
      ))}
    </div>
  );
}
