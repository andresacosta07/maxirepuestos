import { useMemo, useState } from 'react';
import { formatCop } from '@maxi/shared';
import { CheckIcon, ChevronIcon, ClipboardIcon } from '../../components/Icons';
import { useToast } from '../../components/Toast';
import { dash, formatInt } from '../../lib/format';
import { useCatalogs, useSuggestions } from '../../lib/queries';
import type { Named, OrderDetail, Suggestion } from '../../lib/types';
import { StockBadge } from '../inventory/StockBadge';
import { DraftOrderDialog, type OrderDraft } from './DraftOrderDialog';
import { OrderDialog } from './OrderDialog';

const NO_SUPPLIER = '';

interface Row {
  item: Suggestion;
  /** The supplier this line will be ordered from (the product's own, unless the user moved it). */
  supplierId: string;
}

/** A header checkbox for a whole group: checked = all, half-checked = some, empty = none. */
function GroupCheckbox({ chosen, total, label, onChange }: { chosen: number; total: number; label: string; onChange: (value: boolean) => void }) {
  return (
    <input
      type="checkbox"
      className="h-4 w-4 accent-[var(--color-primary)]"
      checked={total > 0 && chosen === total}
      ref={(el) => {
        if (el) el.indeterminate = chosen > 0 && chosen < total;
      }}
      onChange={(e) => onChange(e.target.checked)}
      aria-label={label}
      title={label}
    />
  );
}

interface BarProps {
  total: number;
  chosen: number;
  onAll: () => void;
  onNone: () => void;
  onSoldOut: () => void;
  onCollapseAll: (collapsed: boolean) => void;
}

function SelectionBar(props: BarProps) {
  return (
    <div className="card flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
      <span className="mr-2">
        <strong className="tabular">{formatInt(props.chosen)}</strong> de <span className="tabular">{formatInt(props.total)}</span> productos marcados
      </span>
      <button type="button" className="btn btn-secondary !min-h-9" onClick={props.onAll}>
        Marcar todo
      </button>
      <button type="button" className="btn btn-secondary !min-h-9" onClick={props.onNone}>
        Desmarcar todo
      </button>
      <button type="button" className="btn btn-secondary !min-h-9" onClick={props.onSoldOut}>
        Marcar solo agotados
      </button>
      <span className="mx-1 h-6 w-px bg-line" aria-hidden="true" />
      <button type="button" className="btn btn-ghost !min-h-9" onClick={() => props.onCollapseAll(true)}>
        Recoger todo
      </button>
      <button type="button" className="btn btn-ghost !min-h-9" onClick={() => props.onCollapseAll(false)}>
        Desplegar todo
      </button>
      <span className="w-full text-xs text-muted">
        La casilla del título de cada proveedor marca o desmarca todo su grupo; la flecha lo recoge o despliega.
      </span>
    </div>
  );
}

const defaultQuantity = (item: Suggestion): number => Math.max(item.suggestedQuantity, 1);

export function SuggestionsTab() {
  const [includeShortfall, setIncludeShortfall] = useState(false);
  // What the user changed; anything not here uses the default.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [movedTo, setMovedTo] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<OrderDraft | null>(null);
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);

  const suggestions = useSuggestions(includeShortfall);
  const catalogs = useCatalogs();
  const toast = useToast();
  const suppliers: Named[] = catalogs.data?.suppliers.filter((s) => s.isActive) ?? [];

  // Groups the person folded or unfolded; the "Sin proveedor" group starts folded (it is only information).
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const isCollapsed = (supplierId: string) => collapsed[supplierId] ?? supplierId === NO_SUPPLIER;
  const toggleGroup = (supplierId: string) => setCollapsed((c) => ({ ...c, [supplierId]: !isCollapsed(supplierId) }));
  // Products without a supplier rarely rotate: they are information, start unmarked and their group starts collapsed.
  const withoutSupplier = useMemo(
    () => new Set((suggestions.data?.groups ?? []).filter((g) => !g.supplier).flatMap((g) => g.items.map((i) => i.productId))),
    [suggestions.data],
  );
  const isPicked = (item: Suggestion) => picked[item.productId] ?? !withoutSupplier.has(item.productId);
  /** Marks (or unmarks) many lines at once: everything, one supplier's group, or only what is sold out. */
  const pickAll = (rows: Row[], value: boolean | ((item: Suggestion) => boolean)) =>
    setPicked((p) => {
      const next = { ...p };
      for (const { item } of rows) next[item.productId] = typeof value === 'function' ? value(item) : value;
      return next;
    });
  const quantityOf = (item: Suggestion) => quantities[item.productId] ?? String(defaultQuantity(item));
  const parsedQuantity = (item: Suggestion) => Number(quantityOf(item));
  const validQuantity = (item: Suggestion) => Number.isInteger(parsedQuantity(item)) && parsedQuantity(item) > 0;

  // Regroup by the supplier each line will be ordered from.
  const groups = useMemo(() => {
    const map = new Map<string, Row[]>();
    for (const group of suggestions.data?.groups ?? []) {
      for (const item of group.items) {
        // What is already on order (enough to reach the target) lives in "Pedidos realizados", not here.
        if (item.covered) continue;
        const supplierId = movedTo[item.productId] ?? group.supplier?.id ?? NO_SUPPLIER;
        const rows = map.get(supplierId);
        if (rows) rows.push({ item, supplierId });
        else map.set(supplierId, [{ item, supplierId }]);
      }
    }
    const names = new Map((catalogs.data?.suppliers ?? []).map((s) => [s.id, s.name]));
    const nameOf = (id: string) => names.get(id) ?? '';
    return [...map.entries()].sort(([a], [b]) => (a === NO_SUPPLIER ? 1 : b === NO_SUPPLIER ? -1 : nameOf(a).localeCompare(nameOf(b), 'es')));
  }, [suggestions.data, movedTo, catalogs.data]);

  // What can be ordered now (the "Sin proveedor" group is left out of "Marcar todo").
  const allRows = useMemo(() => groups.flatMap(([id, rows]) => (id === NO_SUPPLIER ? [] : rows)), [groups]);

  /** Opens the review of the order. Nothing is saved until the person confirms it there. */
  function review(supplierId: string, supplierName: string, rows: Row[]) {
    const lines = rows
      .filter((r) => isPicked(r.item) && validQuantity(r.item))
      .map((r) => ({ productId: r.item.productId, brand: r.item.brand, ref: r.item.ref, application: r.item.application, quantity: parsedQuantity(r.item) }));
    if (!supplierId || lines.length === 0) return;
    setDraft({ supplierId, supplierName, lines });
  }

  function saved(order: OrderDetail) {
    toast('success', `Pedido ${order.code} guardado. Ya puedes enviarlo al proveedor.`);
    setPicked({});
    setDraft(null);
    setOpenOrderId(order.id);
  }

  if (suggestions.isPending) return <div className="skeleton h-48 w-full" aria-label="Cargando productos por pedir" />;
  if (suggestions.isError)
    return (
      <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
        {suggestions.error.message}
      </p>
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          Estos son los productos <strong className="text-text">agotados o con stock bajo</strong>, agrupados por proveedor. Revisa las cantidades (sugerimos lo
          que falta para llegar al stock objetivo), cambia el proveedor si hace falta y toca «Revisar y crear pedido»: verás cómo queda y solo se guarda cuando
          lo confirmes. Lo que ya pediste aparece en «Pedidos realizados».
        </p>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[var(--color-primary)]"
            checked={includeShortfall}
            onChange={(e) => setIncludeShortfall(e.target.checked)}
          />
          Incluir los que aún no llegan al objetivo
        </label>
      </div>

      {groups.length > 0 && (
        <SelectionBar
          total={allRows.length}
          chosen={allRows.filter((r) => isPicked(r.item)).length}
          onAll={() => pickAll(allRows, true)}
          onNone={() => pickAll(allRows, false)}
          onSoldOut={() => pickAll(allRows, (item) => item.stockStatus === 'SOLD_OUT')}
          onCollapseAll={(value) => setCollapsed(Object.fromEntries(groups.map(([id]) => [id, id === NO_SUPPLIER ? true : value])))}
        />
      )}

      {groups.length === 0 && (
        <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-ok-soft text-ok">
            <CheckIcon size={28} />
          </span>
          <h3 className="text-lg font-semibold">¡Todo en orden!</h3>
          <p className="max-w-sm text-sm text-muted">No hay productos agotados ni con stock bajo. Cuando aparezcan, los verás aquí agrupados por proveedor.</p>
        </div>
      )}

      {groups.map(([supplierId, rows], index) => {
        const supplier = suppliers.find((s) => s.id === supplierId);
        const chosen = rows.filter((r) => isPicked(r.item));
        const units = chosen.reduce((s, r) => s + (validQuantity(r.item) ? parsedQuantity(r.item) : 0), 0);
        const cost = chosen.reduce((s, r) => s + (validQuantity(r.item) ? parsedQuantity(r.item) * (r.item.costGross ?? 0) : 0), 0);
        const ready = supplierId !== NO_SUPPLIER && chosen.length > 0 && chosen.every((r) => validQuantity(r.item));
        const informative = supplierId === NO_SUPPLIER;
        const folded = isCollapsed(supplierId);
        return (
          <section
            key={supplierId || 'none'}
            className={`card overflow-hidden ${informative ? 'border-accent/30' : ''}`}
            aria-label={`Pedido para ${supplier?.name ?? 'productos sin proveedor'}`}
            data-tour={index === 0 ? 'orders-group' : undefined}
          >
            <header
              className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${informative ? 'bg-accent-soft/40' : 'bg-surface-2/60'} ${folded ? '' : 'border-b border-line'}`}
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
                onClick={() => toggleGroup(supplierId)}
                aria-expanded={!folded}
                title={folded ? 'Desplegar' : 'Recoger'}
              >
                <span className={`text-muted transition-transform ${folded ? '-rotate-90' : ''}`} aria-hidden="true">
                  <ChevronIcon direction="down" size={20} />
                </span>
                <span className="min-w-0">
                  <span className={`block text-lg font-semibold ${informative ? 'text-accent' : ''}`}>
                    {supplier ? supplier.name : `${formatInt(rows.length)} productos sin proveedor`}
                  </span>
                  <span className="block text-sm text-muted">
                    {informative
                      ? 'Solo informativo: casi no rotan.'
                      : `${chosen.length} de ${rows.length} seleccionados · ${formatInt(units)} unidades${cost > 0 ? ` · costo aprox. ${formatCop(cost)}` : ''}`}
                  </span>
                </span>
              </button>
              {!informative && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!ready}
                  onClick={() => review(supplierId, supplier?.name ?? '', rows)}
                  data-tour={index === 0 ? 'orders-create' : undefined}
                >
                  <ClipboardIcon size={18} /> Revisar y crear pedido
                </button>
              )}
            </header>
            {informative && !folded && (
              <p className="border-b border-line px-4 py-2 text-sm text-accent">
                Estos productos no tienen proveedor. Para pedir uno, elige a quién en la columna «Pedir a» y pasa al grupo de ese proveedor (ya marcado).
              </p>
            )}

            {/* Un grupo recogido no se dibuja (M-20): con muchos productos sin proveedor eran cientos de filas ocultas. */}
            {!folded && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[960px] text-left text-sm">
                  <caption className="sr-only">Productos por pedir a {supplier?.name ?? 'proveedor sin asignar'}</caption>
                  <thead className="text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th scope="col" className="w-10 px-4 py-2">
                        <GroupCheckbox
                          chosen={chosen.length}
                          total={rows.length}
                          label={`Marcar todos los de ${supplier?.name ?? 'sin proveedor'}`}
                          onChange={(value) => pickAll(rows, value)}
                        />
                      </th>
                      <th scope="col" className="px-2 py-2">
                        Producto
                      </th>
                      <th scope="col" className="px-2 py-2">
                        Posición
                      </th>
                      <th scope="col" className="px-2 py-2">
                        Lado
                      </th>
                      <th scope="col" className="px-2 py-2">
                        Estado
                      </th>
                      <th scope="col" className="px-2 py-2 text-right">
                        Stock
                      </th>
                      <th scope="col" className="px-2 py-2">
                        Cantidad
                      </th>
                      <th scope="col" className="px-2 py-2">
                        Pedir a
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ item }) => (
                      <tr key={item.productId} className={`border-t border-line ${isPicked(item) ? '' : 'opacity-70'}`}>
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[var(--color-primary)]"
                            checked={isPicked(item)}
                            onChange={(e) => setPicked((p) => ({ ...p, [item.productId]: e.target.checked }))}
                            aria-label={`Incluir ${item.brand} ${item.ref} en el pedido`}
                          />
                        </td>
                        <td className="max-w-[24rem] px-2 py-3">
                          <span className="font-semibold">
                            {item.brand} <span className="text-muted">·</span> {item.ref}
                          </span>
                          <span className="line-clamp-1 block text-muted">{item.application}</span>
                          <span className="font-mono text-xs text-muted">{item.sku}</span>
                        </td>
                        <td className="whitespace-nowrap px-2 py-3">{dash(item.position)}</td>
                        <td className="whitespace-nowrap px-2 py-3">{dash(item.side)}</td>
                        <td className="px-2 py-3">
                          <StockBadge status={item.stockStatus} shortfall={item.shortfall} onOrder={item.onOrder} />
                          {item.covered && <span className="mt-1 block text-xs text-muted">Lo ya pedido cubre el objetivo.</span>}
                        </td>
                        <td className="tabular px-2 py-3 text-right">
                          {formatInt(item.stockOnHand)} <span className="text-xs text-muted">/ obj. {formatInt(item.targetStock)}</span>
                        </td>
                        <td className="px-2 py-3">
                          <label className="sr-only" htmlFor={`q-${item.productId}`}>
                            Cantidad a pedir de {item.brand} {item.ref}
                          </label>
                          <input
                            id={`q-${item.productId}`}
                            className="input tabular !min-h-9 !w-20"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={1}
                            value={quantityOf(item)}
                            onChange={(e) => setQuantities((q) => ({ ...q, [item.productId]: e.target.value }))}
                            aria-invalid={isPicked(item) && !validQuantity(item)}
                          />
                        </td>
                        <td className="px-2 py-3">
                          <label className="sr-only" htmlFor={`s-${item.productId}`}>
                            Proveedor de {item.brand} {item.ref}
                          </label>
                          <select
                            id={`s-${item.productId}`}
                            className="input !min-h-9 w-auto min-w-36"
                            value={supplierId}
                            onChange={(e) => {
                              const target = e.target.value;
                              setMovedTo((m) => ({ ...m, [item.productId]: target }));
                              // Choosing a supplier means "I want to order it": it arrives marked in that supplier's group.
                              if (target !== NO_SUPPLIER) setPicked((p) => ({ ...p, [item.productId]: true }));
                            }}
                          >
                            <option value={NO_SUPPLIER}>Sin proveedor (asignar después)</option>
                            {suppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}

      {draft && <DraftOrderDialog draft={draft} onClose={() => setDraft(null)} onSaved={saved} />}
      {openOrderId && <OrderDialog orderId={openOrderId} onClose={() => setOpenOrderId(null)} />}
    </div>
  );
}
