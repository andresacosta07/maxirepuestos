import { useEffect, useState } from 'react';
import { quantityDigits, quantityValue } from './quantityText';

interface Props {
  id: string;
  value: number;
  /** El stock del repuesto (no se puede vender más). */
  max: number;
  onChange: (quantity: number) => void;
}

/**
 * Campo de cantidad que se puede borrar y escribir de nuevo («1» → «» → «5»). Mientras está vacío la venta conserva la última
 * cantidad válida; al salir del campo vacío vuelve a mostrarla. Si se escribe más que el stock, queda el stock.
 */
export function QuantityInput({ id, value, max, onChange }: Props) {
  const [text, setText] = useState(String(value));

  // Si la cantidad cambia por fuera (p. ej. «Agregar» otra vez desde el buscador), el campo la muestra.
  useEffect(() => {
    setText((current) => (quantityValue(current, max) === value ? current : String(value)));
  }, [value, max]);

  return (
    <input
      id={id}
      className="input tabular w-24"
      type="text"
      inputMode="numeric"
      autoComplete="off"
      // Un campo de texto mide ~20 letras por defecto y ensancharía la columna; la cantidad cabe en 5.
      size={5}
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const digits = quantityDigits(e.target.value);
        const quantity = quantityValue(digits, max);
        setText(quantity !== null && quantity !== Number(digits) ? String(quantity) : digits);
        if (quantity !== null && quantity !== value) onChange(quantity);
      }}
      onBlur={() => setText(String(value))}
    />
  );
}
