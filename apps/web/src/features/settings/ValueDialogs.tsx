import { useState, type ReactNode } from 'react';
import { ROUNDING_RULES, ROUNDING_RULE_LABELS, type RoundingRule, type RuleChange } from '@maxi/shared';
import { InfoTip } from '../../components/InfoTip';
import type { GlossaryKey } from '../../lib/glossary';
import { MAX_MARGIN, fractionToText, textToFraction } from '../../lib/percent';
import type { GeneralSettings } from '../../lib/types';
import { ChangeDialog } from './ChangeDialog';

function PercentField({
  id,
  label,
  tip,
  value,
  onChange,
  placeholder,
  hint,
}: {
  id: string;
  label: string;
  tip: GlossaryKey;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 flex items-center text-sm font-semibold">
        {label} <InfoTip term={tip} label={label.toLowerCase()} />
      </label>
      <input
        id={id}
        className="input tabular sm:max-w-[12rem]"
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

const valid = (v: number | undefined, max: number): v is number => v !== undefined && !Number.isNaN(v) && v <= max;

/** IVA, default margin and rounding: they apply to every product. */
export function GeneralDialog({ current, onClose }: { current: GeneralSettings; onClose: () => void }) {
  const [iva, setIva] = useState(fractionToText(current.ivaPct));
  const [margin, setMargin] = useState(fractionToText(current.marginPct));
  const [rounding, setRounding] = useState<RoundingRule>(current.roundingRule);

  const ivaValue = textToFraction(iva);
  const marginValue = textToFraction(margin);
  const ready = valid(ivaValue, 1) && valid(marginValue, MAX_MARGIN);
  const change: RuleChange | null = ready ? { type: 'GENERAL', changes: { ivaPct: ivaValue, marginPct: marginValue, roundingRule: rounding } } : null;
  const unchanged = ready && ivaValue === current.ivaPct && marginValue === current.marginPct && rounding === current.roundingRule;

  const form: ReactNode = (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Estos tres valores valen para todos los productos. El descuento depende del proveedor y la utilidad puede ser distinta por categoría o por producto.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <PercentField id="g-iva" label="IVA (%)" tip="iva" value={iva} onChange={setIva} placeholder="19" />
        <PercentField id="g-margin" label="Utilidad general (%)" tip="generalMargin" value={margin} onChange={setMargin} placeholder="45" />
      </div>
      <div className="sm:max-w-xs">
        <label htmlFor="g-rounding" className="mb-1 flex items-center text-sm font-semibold">
          Redondeo <InfoTip term="rounding" label="el redondeo" />
        </label>
        <select id="g-rounding" className="input" value={rounding} onChange={(e) => setRounding(e.target.value as RoundingRule)}>
          {ROUNDING_RULES.map((r) => (
            <option key={r} value={r}>
              {ROUNDING_RULE_LABELS[r]}
            </option>
          ))}
        </select>
      </div>
      {!ready && <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">Revisa el IVA (0 a 100) y la utilidad: deben ser números.</p>}
    </div>
  );

  return (
    <ChangeDialog
      title="Configuración general"
      onClose={onClose}
      form={form}
      change={change}
      unchanged={unchanged}
      note="Los productos con utilidad propia o con la utilidad de su categoría no cambian si solo modificas la utilidad general."
    />
  );
}

/** The margin of one category (empty = it follows the general margin). */
export function MarginDialog({
  categoryId,
  name,
  current,
  general,
  onClose,
}: {
  categoryId: string;
  name: string;
  current: number | null;
  general: number;
  onClose: () => void;
}) {
  const [margin, setMargin] = useState(fractionToText(current));
  const value = textToFraction(margin);
  const ready = value === undefined || valid(value, MAX_MARGIN);
  const change: RuleChange | null = ready ? { type: 'CATEGORY', id: categoryId, marginPct: value ?? null } : null;
  const unchanged = (value ?? null) === current;

  const form: ReactNode = (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        La utilidad de los productos de esta categoría. Déjala vacía para que use la utilidad general ({fractionToText(general)} %). Los productos que tengan
        una utilidad propia no cambian.
      </p>
      <PercentField
        id="m-margin"
        label="Utilidad de la categoría (%)"
        tip="categoryMargin"
        value={margin}
        onChange={setMargin}
        placeholder={`General: ${fractionToText(general)}`}
      />
      {!ready && <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">Escribe un número (ej. 50) o deja el campo vacío.</p>}
    </div>
  );
  return (
    <ChangeDialog
      title={`Utilidad de ${name}`}
      onClose={onClose}
      form={form}
      change={change}
      unchanged={unchanged}
      note="Solo cambian los productos de esta categoría que no tienen una utilidad propia."
    />
  );
}

/** The discount of one supplier (empty = no discount). */
export function DiscountDialog({ supplierId, name, current, onClose }: { supplierId: string; name: string; current: number | null; onClose: () => void }) {
  const [discount, setDiscount] = useState(fractionToText(current));
  const value = textToFraction(discount);
  const ready = value === undefined || valid(value, 1);
  const change: RuleChange | null = ready ? { type: 'SUPPLIER', id: supplierId, discountPct: value ?? null } : null;
  const unchanged = (value ?? null) === current;

  const form: ReactNode = (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        El descuento que te hace este proveedor sobre el precio bruto. Se aplica a todos sus productos. Déjalo vacío si no tiene descuento.
      </p>
      <PercentField id="d-discount" label="Descuento del proveedor (%)" tip="supplierDiscount" value={discount} onChange={setDiscount} placeholder="Ej. 15" />
      {!ready && <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm text-muted">Escribe un número entre 0 y 100, o deja el campo vacío.</p>}
    </div>
  );
  return (
    <ChangeDialog
      title={`Descuento de ${name}`}
      onClose={onClose}
      form={form}
      change={change}
      unchanged={unchanged}
      note="Solo cambian los productos de este proveedor."
    />
  );
}
