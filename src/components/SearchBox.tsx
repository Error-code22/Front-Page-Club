import { forwardRef, useCallback } from 'react';
import { cn } from './cn';

export interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  'aria-label'?: string;
}

export const SearchBox = forwardRef<HTMLInputElement, SearchBoxProps>(
  (
    {
      value,
      onChange,
      placeholder,
      autoFocus,
      className,
      inputRef,
      onKeyDown,
      'aria-label': ariaLabel,
    },
    ref,
  ) => {
    const setRef = useCallback(
      (node: HTMLInputElement | null) => {
        if (typeof ref === 'function') ref(node);
        else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = node;
        if (typeof inputRef === 'function') inputRef(node);
        else if (inputRef)
          (inputRef as React.MutableRefObject<HTMLInputElement | null>).current = node;
      },
      [ref, inputRef],
    );

    const handleChange = useCallback(
      (event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.value),
      [onChange],
    );
    const handleClear = useCallback(() => onChange(''), [onChange]);

    return (
      <div className={cn('relative', className)}>
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none">
          🔍
        </span>
        <input
          ref={setRef}
          type="search"
          value={value}
          onChange={handleChange}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          autoFocus={autoFocus}
          aria-label={ariaLabel ?? placeholder ?? 'Search'}
          autoComplete="off"
          spellCheck={false}
          className={cn(
            'w-full min-h-tap pl-10 pr-8 py-2.5 sm:py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm sm:text-base placeholder-text-muted focus:border-brand focus:outline-none transition-colors',
          )}
        />
        {value !== '' && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-fg"
          >
            ✕
          </button>
        )}
      </div>
    );
  },
);

SearchBox.displayName = 'SearchBox';
