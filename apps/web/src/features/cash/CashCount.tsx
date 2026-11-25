import { formatCop } from '@maxi/shared';
import { MoneyInput } from '../../components/MoneyInput';
import { accountLook } from './accountStyle';
import type { CountRow } from './cashMath';

/** A signed difference: red when money is missing, green when it is extra, grey when it matches. */
export function Difference({ value }: { value: number }) {
  if (value === 0) return <span className="text-muted">Sin diferencia</span>;
  return (
    <span className={`font-semibold ${value < 0 ? 'text-danger' : 'text-ok'}`}>
      {value < 0 ? 'Faltan ' : 'Sobran '}
      {formatCop(Math.abs(value))}
    </span>
  );
}

interface Props {
  rows: CountRow[];
  readOnly: boolean;
  typed: Record<string, string>;
  onType: (accountId: string, digits: string) => void;
}

/** The cuadre, account by account: what the books expect and what was really counted (like the owner's Excel). */
export function CashCount({ rows, readOnly, typed, onType }: Props) {
  const total = rows.reduce((sum, r) => sum + r.counted, 0);
  const difference = rows.reduce((sum, r) => sum + r.difference, 0);
  const cash = rows.find((r) => r.account.kind === 'CASH');
  const others = rows.filter((r) => r.account.kind !== 'CASH');

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted">
        Cómo se lee: <strong>Saldo anterior</strong> (lo que había al empezar el día) + <strong>Cobrado</strong> (ventas y abonos) +{' '}
        <strong>Otras entradas</strong> − <strong>Salidas</strong> (gastos, almuerzo, mecánico, pagos de facturas) = <strong>Esperado</strong>. Escribe lo que
        realmente hay y la diferencia te dice si falta o sobra.
      </p>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-sm">
          <caption className="sr-only">Cuadre del día por cuenta</caption>
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              {[
                'Cuenta',
                'Saldo anterior',
                'Cobrado',
                'Otras entradas',
                'Salidas',
                'Esperado',
                readOnly ? 'Contado' : 'Lo que hay (cuéntalo)',
                'Diferencia',
              ].map((h, i) => (
                <th key={h} scope="col" className={`px-3 py-3 font-semibold ${i > 0 && i < 7 ? 'text-right' : ''}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const look = accountLook(r.account);
              return (
                <tr key={r.account.id} className="border-t border-line">
                  <th scope="row" className={`whitespace-nowrap border-l-4 px-3 py-3 font-semibold ${look.edge}`}>
                    <span className="flex items-center gap-2">
                      <span className={`grid h-8 w-8 place-items-center rounded-lg ${look.chip}`}>{look.icon}</span>
                      {r.account.name}
                      {!r.account.isActive && <span className="badge bg-surface-2 text-muted">Desactivada</span>}
                    </span>
                  </th>
                  <td className="tabular px-3 py-3 text-right">{formatCop(r.openingBalance)}</td>
                  <td className="tabular px-3 py-3 text-right">{formatCop(r.salesIn)}</td>
                  <td className="tabular px-3 py-3 text-right">{formatCop(r.entriesIn)}</td>
                  <td className="tabular px-3 py-3 text-right">{formatCop(r.out)}</td>
                  <td className="tabular px-3 py-3 text-right font-semibold">{formatCop(r.expected)}</td>
                  <td className="px-3 py-3 text-right">
                    {readOnly ? (
                      <span className="tabular font-semibold">{formatCop(r.counted)}</span>
                    ) : (
                      <MoneyInput
                        className="ml-auto w-40 text-right"
                        aria-label={`Lo que hay en ${r.account.name}`}
                        value={typed[r.account.id] ?? String(r.counted)}
                        onChange={(digits) => onType(r.account.id, digits)}
                      />
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <Difference value={r.difference} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-line bg-surface-2">
              <th scope="row" className="px-3 py-3 font-semibold" colSpan={5}>
                Total activo
              </th>
              <td className="tabular px-3 py-3 text-right font-semibold">{formatCop(rows.reduce((sum, r) => sum + r.expected, 0))}</td>
              <td className="tabular px-3 py-3 text-right text-base font-bold">{formatCop(total)}</td>
              <td className="whitespace-nowrap px-3 py-3">
                <Difference value={difference} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* The same summary as the owner's Excel. */}
      <dl className="grid gap-x-6 gap-y-1 rounded-xl bg-surface-2 px-4 py-3 text-sm sm:grid-cols-2" aria-label="Resumen como el Excel">
        {cash && (
          <>
            <Line label="Efectivo anterior" value={cash.openingBalance} />
            <Line label="Efectivo del día" value={cash.counted - cash.openingBalance} />
            <Line label="Efectivo total" value={cash.counted} strong />
          </>
        )}
        {others.map((r) => (
          <Line key={r.account.id} label={r.account.name} value={r.counted} />
        ))}
        <Line label="TOTAL ACTIVO" value={total} strong />
      </dl>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className={strong ? 'font-semibold' : 'text-muted'}>{label}</dt>
      <dd className={`tabular ${strong ? 'text-base font-bold' : 'font-medium'}`}>{formatCop(value)}</dd>
    </div>
  );
}
