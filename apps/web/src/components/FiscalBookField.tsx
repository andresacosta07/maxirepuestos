/** "Va al libro fiscal": the owner decides product by product (its sales are written in the book). */
export function FiscalBookField({ id, checked, onChange }: { id: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 text-sm">
      <input id={id} type="checkbox" className="mt-1 h-4 w-4 accent-[var(--color-primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <strong>Va al libro fiscal</strong>
        <span className="block text-muted">Sus ventas se escriben solas en el libro fiscal del mes (con el precio real de venta).</span>
      </span>
    </label>
  );
}
