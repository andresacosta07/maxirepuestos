import { toUpper } from '@maxi/shared';
import type { DraftCustomer } from './saleDraft';

interface Props {
  customer: DraftCustomer;
  errors: Record<string, string>;
  /** Labor needs all four; money still owed needs name and phone. */
  needsVehicle: boolean;
  needsContact: boolean;
  /** El cliente no dejó datos: ningún campo es obligatorio. */
  skipped: boolean;
  onChange: (customer: DraftCustomer) => void;
}

interface FieldProps {
  id: string;
  label: string;
  required: boolean;
  value: string;
  error?: string;
  inputMode?: 'tel';
  placeholder: string;
  maxLength: number;
  onChange: (value: string) => void;
}

function Field({ id, label, required, value, error, inputMode, placeholder, maxLength, onChange }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label}
        {required && <span className="text-danger"> *</span>}
      </label>
      <input
        id={id}
        className="input"
        value={value}
        inputMode={inputMode}
        placeholder={placeholder}
        maxLength={maxLength}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
      {/* Only a wrong value is shown here; what is simply missing is listed in the summary. */}
      {error && value.trim() !== '' && <p className="mt-1 text-xs font-medium text-danger">{error}</p>}
    </div>
  );
}

/** Customer and vehicle: no registry, they are saved inside the sale. Nothing is autocompleted (a customer may bring several vehicles). */
export function SaleCustomerForm({ customer, errors, needsVehicle, needsContact, skipped, onChange }: Props) {
  const set = (patch: Partial<DraftCustomer>) => onChange({ ...customer, ...patch });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field
        id="sale-name"
        label="Nombre del cliente"
        required={needsContact && !skipped}
        value={customer.customerName}
        error={errors.customerName}
        placeholder="Ej. JUAN PÉREZ"
        maxLength={100}
        onChange={(v) => set({ customerName: toUpper(v) })}
      />
      <Field
        id="sale-phone"
        label="Teléfono"
        required={needsContact && !skipped}
        value={customer.customerPhone}
        error={errors.customerPhone}
        inputMode="tel"
        placeholder="Ej. 300 123 4567"
        maxLength={20}
        onChange={(v) => set({ customerPhone: v })}
      />
      <Field
        id="sale-plate"
        label="Placa del vehículo"
        required={needsVehicle && !skipped}
        value={customer.vehiclePlate}
        error={errors.vehiclePlate}
        placeholder="Ej. ABC123"
        maxLength={10}
        onChange={(v) => set({ vehiclePlate: toUpper(v) })}
      />
      <Field
        id="sale-model"
        label="Modelo del vehículo"
        required={needsVehicle && !skipped}
        value={customer.vehicleModel}
        error={errors.vehicleModel}
        placeholder="Ej. CHEVROLET SPARK GT 2015"
        maxLength={100}
        onChange={(v) => set({ vehicleModel: toUpper(v) })}
      />
      <div className="sm:col-span-2">
        <label htmlFor="sale-notes" className="mb-1 block text-sm font-semibold">
          Observaciones (opcional)
        </label>
        <input
          id="sale-notes"
          className="input"
          value={customer.notes}
          maxLength={300}
          placeholder="Aparecen en el comprobante. Ej. Garantía de 30 días"
          autoComplete="off"
          onChange={(e) => set({ notes: e.target.value })}
        />
      </div>
    </div>
  );
}
