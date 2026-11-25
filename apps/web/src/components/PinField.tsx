import { useState } from 'react';
import { PIN_MAX_LENGTH, PIN_MIN_LENGTH } from '@maxi/shared';

interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (digits: string) => void;
  /** "current-password" asks the browser to fill it; "new-password" to suggest nothing. */
  autoComplete?: 'current-password' | 'new-password';
  hint?: string;
  autoFocus?: boolean;
  invalid?: boolean;
}

/** A PIN box: numbers only (the keyboard of a phone opens in numeric mode), hidden by default, with a «Mostrar» switch. */
export function PinField({ id, label, value, onChange, autoComplete = 'current-password', hint, autoFocus, invalid }: Props) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          className="input tabular !pr-20 tracking-[0.35em]"
          type={visible ? 'text' : 'password'}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={autoComplete}
          maxLength={PIN_MAX_LENGTH}
          value={value}
          placeholder={'•'.repeat(PIN_MIN_LENGTH)}
          aria-invalid={invalid || undefined}
          data-autofocus={autoFocus || undefined}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, PIN_MAX_LENGTH))}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-xs font-semibold text-accent hover:bg-accent-soft"
          aria-pressed={visible}
        >
          {visible ? 'Ocultar' : 'Mostrar'}
        </button>
      </div>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
