import { BUSINESS, type ReceiptModel } from '@maxi/shared';

/**
 * The receipt as it will look in the PDF (same texts: both come from the receipt model).
 * It is always white "paper", also in dark mode, because that is what the customer gets.
 */
export function ReceiptPaper({ model }: { model: ReceiptModel }) {
  return (
    <article
      className="relative mx-auto w-full max-w-[470px] overflow-hidden rounded-xl bg-white p-6 text-slate-900 shadow-pop ring-1 ring-black/10"
      aria-label={`Vista previa del comprobante ${model.number}`}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <img src="/logo-horizontal-color.png" alt={BUSINESS.name} className="h-auto w-48" />
          <p className="mt-2 max-w-[15rem] text-[9px] font-bold uppercase leading-tight tracking-wide text-slate-500">{BUSINESS.tagline}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[9px] font-bold uppercase tracking-widest text-slate-500">{model.title}</p>
          <p className="text-xl font-bold leading-tight text-[#F8323F]">N.º {model.number}</p>
          <p className="text-[11px] text-slate-500">{model.dateText}</p>
        </div>
      </header>

      <div className="mt-3 flex h-[3px]" aria-hidden="true">
        <span className="w-[28%] bg-[#F8323F]" />
        <span className="w-[72%] bg-[#1134C3]" />
      </div>

      <section className="mt-3 grid grid-cols-[1.2fr_1fr] gap-x-3 gap-y-0.5 text-[10px]">
        <p className="font-bold">
          {BUSINESS.owner} · NIT {BUSINESS.nit}
        </p>
        <p>{BUSINESS.email}</p>
        <p>{BUSINESS.address}</p>
        <p>Facebook: {BUSINESS.facebook}</p>
        <p>{BUSINESS.city}</p>
        <p>Instagram: @{BUSINESS.instagram}</p>
        <p>{BUSINESS.phones.join(' · ')}</p>
        <p className="font-bold text-[#1134C3]">{BUSINESS.brands.join(' · ')}</p>
      </section>

      {model.customer.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-slate-100 px-3 py-2.5">
          {model.customer.map((field) => (
            <div key={field.label} className="min-w-0">
              <dt className="text-[8.5px] font-bold uppercase tracking-wider text-slate-500">{field.label}</dt>
              <dd className="truncate text-[13px] font-bold">{field.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <table className="mt-3 w-full border-collapse text-left text-[12px]">
        <caption className="sr-only">Detalle de la venta</caption>
        <thead>
          <tr className="bg-[#1134C3] text-[9px] uppercase tracking-wider text-white">
            <th scope="col" className="w-12 px-2 py-1.5 text-center">
              Cant.
            </th>
            <th scope="col" className="px-2 py-1.5">
              Descripción
            </th>
            <th scope="col" className="w-24 px-2 py-1.5 text-right">
              Vr. unit.
            </th>
            <th scope="col" className="w-24 px-2 py-1.5 text-right">
              Valor
            </th>
          </tr>
        </thead>
        <tbody>
          {model.rows.map((row, i) => (
            <tr key={i} className={i % 2 === 1 ? 'bg-slate-100' : ''}>
              <td className="px-2 py-2 text-center font-bold">{row.quantity}</td>
              <td className="px-2 py-2">
                {row.description}
                {row.detail && <span className="block text-[0.7rem] text-slate-500">{row.detail}</span>}
              </td>
              <td className="px-2 py-2 text-right text-slate-500">{row.unitPrice}</td>
              <td className="px-2 py-2 text-right font-bold">{row.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <hr className="border-slate-200" />

      <div className="mt-3 grid grid-cols-[1fr_auto] gap-3">
        <div className="min-h-[72px] rounded-lg border border-slate-200 p-2.5">
          <p className="text-[8.5px] font-bold uppercase tracking-wider text-slate-500">Observaciones</p>
          {model.notes && <p className="mt-1 text-[12px]">{model.notes}</p>}
        </div>
        <div className="w-44">
          <div className="rounded-xl bg-[#1134C3] px-3 py-2 text-white">
            <p className="text-[9px] font-bold uppercase tracking-widest">Total</p>
            <p className="text-right text-xl font-bold leading-tight">{model.totalText}</p>
          </div>
          {model.balanceRows.map((row) => (
            <p key={row.label} className={`mt-1.5 flex justify-between px-1 text-[12px] ${row.warn ? 'font-bold text-[#F8323F]' : 'text-slate-500'}`}>
              <span>{row.label}</span>
              <span className="font-bold">{row.value}</span>
            </p>
          ))}
          {model.fullyPaid && (
            <p className="ml-auto mt-1.5 w-fit rounded-full bg-green-700 px-3 py-0.5 text-[10px] font-bold uppercase tracking-widest text-white">Pagado</p>
          )}
        </div>
      </div>

      <div className="mt-6 flex justify-end">
        <p className="w-44 border-t border-slate-400 pt-1 text-center text-[8.5px] font-bold uppercase tracking-wider text-slate-500">Firma autorizada</p>
      </div>

      <footer className="mt-4 border-t-2 border-[#F8323F] pt-2 text-center">
        <p className="text-[8.5px] font-bold uppercase tracking-wide text-slate-500">{model.footer}</p>
        <p className="mt-1 text-[10px] text-[#1134C3]">¡Gracias por tu compra! · {BUSINESS.name}</p>
      </footer>

      {model.voided && (
        <p
          className="pointer-events-none absolute inset-0 grid place-items-center text-7xl font-black uppercase text-[#F8323F]/15"
          style={{ transform: 'rotate(-32deg)' }}
          aria-hidden="true"
        >
          Anulada
        </p>
      )}
    </article>
  );
}
