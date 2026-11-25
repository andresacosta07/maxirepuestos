import type { InputHTMLAttributes } from 'react';
import { formatCop } from '@maxi/shared';

const MAX_DIGITS = 12;

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'inputMode'> {
  /** Only the digits ("300000"): the field shows them as "$ 300.000". Empty = no value. */
  value: string;
  onChange: (digits: string) => void;
}

/** A money field in whole pesos: the person types digits and the field adds the $ and the thousands separators. */
export function MoneyInput({ value, onChange, className = '', placeholder = '$ 0', ...rest }: Props) {
  const shown = value === '' ? '' : formatCop(Number(value));
  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      className={`input tabular ${className}`}
      value={shown}
      placeholder={placeholder}
      onChange={(event) =>
        onChange(
          event.target.value
            .replace(/\D/g, '')
            .replace(/^0+(?=\d)/, '')
            .slice(0, MAX_DIGITS),
        )
      }
    />
  );
}
