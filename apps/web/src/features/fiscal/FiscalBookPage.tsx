import { useState } from 'react';
import { formatCop, type FiscalBook } from '@maxi/shared';
import { useQuery } from '@tanstack/react-query';
import { DownloadIcon } from '../../components/Icons';
import { MonthPicker, monthLabel } from '../../components/MonthPicker';
import { api } from '../../lib/api';

const currentMonth = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }).slice(0, 7);

/** A signed amount: red when negative (the day bought more than it sold). */
const Money = ({ value, muted }: { value: number; muted?: boolean }) => (
  <span className={`tabular ${value < 0 ? 'text-danger' : value === 0 && muted ? 'text-muted/50' : ''}`}>{value === 0 && muted ? '—' : formatCop(value)}</span>
);

function Total({ label, value, tone }: { label: string; value: number; tone: 'ok' | 'danger' | 'accent' }) {
  const color = { ok: 'bg-ok', danger: 'bg-danger', accent: 'bg-accent' }[tone];
  return (
    <div className="card p-4">
      <span className={`mb-2 block h-1 w-8 rounded-full ${color}`} aria-hidden="true" />
      <p className="text-sm text-muted">{label}</p>
      <p className={`tabular text-2xl font-semibold ${value < 0 ? 'text-danger' : ''}`}>{formatCop(value)}</p>
    </div>
  );
}

/**
 * LIBRO FISCAL (administrator only): written by itself from the sales of the products marked "va al libro fiscal" (real sale price)
 * and the supplier invoices of goods paid in Cuentas por pagar. One row per day, like the owner's Excel, with the month's totals.
 */
export function FiscalBookPage() {
  const thisMonth = currentMonth();
  const [month, setMonth] = useState(thisMonth);
  const book = useQuery({ queryKey: ['fiscal-book', month], queryFn: () => api.get<FiscalBook>(`/fiscal-book/${month}`) });
  const data = book.data;
  const [onlyActivity, setOnlyActivity] = useState(false);
  const rows = data ? (onlyActivity ? data.rows.filter((r) => r.income !== 0 || r.purchases !== 0) : data.rows) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Libro fiscal</h1>
          <p className="max-w-2xl text-muted">
            Se llena solo: los ingresos son las ventas de los productos marcados «Va al libro fiscal» (al precio real de venta) y las compras, las facturas de
            mercancía de los proveedores, el día en que se generó cada factura (por su valor; el real cuando ya se saldó).
          </p>
        </div>
        <a className="btn btn-secondary" href={`/api/fiscal-book/${month}/export.xlsx`} download>
          <DownloadIcon size={18} /> Descargar Excel
        </a>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker value={month} onChange={setMonth} max={thisMonth} current={thisMonth} />
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={onlyActivity} onChange={(e) => setOnlyActivity(e.target.checked)} />
          Mostrar solo los días con movimiento
        </label>
      </div>

      {book.isError && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{book.error.message}</p>}
      {book.isPending && <div className="skeleton h-96 w-full" />}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Total label="Ingresos del mes" value={data.totals.income} tone="ok" />
            <Total label="Compras del mes" value={data.totals.purchases} tone="danger" />
            <Total label="Saldo del mes" value={data.totals.balance} tone="accent" />
          </div>

          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="font-semibold">{monthLabel(month)}</h2>
              <span className="text-xs text-muted">{rows.length} días</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <caption className="sr-only">Libro fiscal de {monthLabel(month)}</caption>
                <thead className="bg-surface-2 text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-center">
                      Día
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Detalle ingreso
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Ingreso diario
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Compras
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Detalle compras
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Saldo
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.day} className="border-t border-line hover:bg-accent-soft/50">
                      <td className="tabular px-3 py-1.5 text-center font-semibold">{r.dayOfMonth}</td>
                      <td className="px-3 py-1.5">{r.incomeDetail}</td>
                      <td className="px-3 py-1.5 text-right">
                        <Money value={r.income} muted />
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <Money value={r.purchases} muted />
                      </td>
                      <td className="px-3 py-1.5 text-muted">{r.purchaseDetail}</td>
                      <td className="px-3 py-1.5 text-right font-semibold">
                        <Money value={r.balance} muted />
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-muted">
                        Este mes no tiene ventas de productos del libro fiscal ni facturas de proveedor.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-line bg-surface-2 font-bold">
                    <td />
                    <td className="px-3 py-2">TOTALES</td>
                    <td className="px-3 py-2 text-right">
                      <Money value={data.totals.income} />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Money value={data.totals.purchases} />
                    </td>
                    <td className="px-3 py-2 text-right">SALDO</td>
                    <td className="px-3 py-2 text-right text-base">
                      <Money value={data.totals.balance} />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
