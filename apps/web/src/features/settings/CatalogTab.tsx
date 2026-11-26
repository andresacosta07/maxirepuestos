import { useState, type ReactNode } from 'react';
import { LoadErrorRow } from '../../components/LoadError';
import { PlusIcon, SearchIcon } from '../../components/Icons';
import { useToast } from '../../components/Toast';
import { formatInt } from '../../lib/format';
import { useCatalogAction, type CatalogKind } from '../../lib/queries';
import { NameDialog } from './NameDialog';

export interface CatalogRow {
  id: string;
  name: string;
  productCount: number;
  /** Locations cannot be deactivated (undefined). */
  isActive?: boolean;
  /** Extra text shown next to the name (e.g. the SKU prefix). */
  tag?: string;
  /** A second line under the name (e.g. the contact data of a supplier). */
  detail?: ReactNode;
}

interface Props {
  kind: CatalogKind;
  title: string;
  noun: string;
  newTitle: string;
  intro: string;
  rows: CatalogRow[];
  loading: boolean;
  /** La lista no se pudo cargar: se avisa en vez de mostrar «No hay resultados.» (M-16). */
  failure?: { error: Error; retry: () => void } | null;
  /** Replace the generic dialogs (e.g. a supplier has more data than a name). */
  onNew?: () => void;
  onEdit?: (row: CatalogRow) => void;
  editLabel?: string;
  /** More buttons per row (e.g. "Posición y lado" of a category). */
  rowActions?: (row: CatalogRow) => ReactNode;
  /** An extra column (e.g. the margin of a category or the discount of a supplier) with its own edit action. */
  extra?: { header: string; render: (row: CatalogRow) => ReactNode; actionLabel: string; onAction: (row: CatalogRow) => void };
}

/** One parametric list: search, create, rename, activate/deactivate (nothing is ever deleted, history is kept). */
export function CatalogTab({ kind, title, noun, newTitle, intro, rows, loading, failure, extra, onNew, onEdit, editLabel = 'Renombrar', rowActions }: Props) {
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(true);
  const [dialog, setDialog] = useState<{ item?: { id: string; name: string } } | null>(null);
  const { update } = useCatalogAction();
  const toast = useToast();
  const canDeactivate = rows.some((r) => r.isActive !== undefined);

  const shown = rows
    .filter((r) => r.name.toLowerCase().includes(search.toLowerCase()) || r.tag?.toLowerCase().includes(search.toLowerCase()))
    .filter((r) => showInactive || r.isActive !== false);

  function toggle(row: CatalogRow) {
    update.mutate(
      { kind, id: row.id, body: { isActive: row.isActive === false } },
      { onSuccess: () => toast('success', row.isActive === false ? 'Reactivado' : 'Desactivado') },
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">{intro}</p>
        <button type="button" className="btn btn-primary" onClick={() => (onNew ? onNew() : setDialog({}))}>
          <PlusIcon size={18} /> {newTitle}
        </button>
      </div>

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <div className="relative min-w-60 flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon size={18} />
            </span>
            <label htmlFor={`search-${kind}`} className="sr-only">
              Buscar en {title}
            </label>
            <input
              id={`search-${kind}`}
              type="search"
              className="input !pl-10"
              placeholder={`Buscar ${noun}…`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoComplete="off"
            />
          </div>
          {canDeactivate && (
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--color-primary)]"
                checked={showInactive}
                onChange={(e) => setShowInactive(e.target.checked)}
              />
              Mostrar desactivados
            </label>
          )}
        </div>

        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <caption className="sr-only">{title}</caption>
            <thead className="sticky top-0 bg-surface text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-4 py-2">
                  Nombre
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Productos
                </th>
                {extra && (
                  <th scope="col" className="px-3 py-2">
                    {extra.header}
                  </th>
                )}
                <th scope="col" className="px-4 py-2">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={4} className="px-4 py-4">
                    <div className="skeleton h-8 w-full" />
                  </td>
                </tr>
              )}
              {shown.map((row) => (
                <tr key={row.id} className={`border-t border-line ${row.isActive === false ? 'text-muted' : ''}`}>
                  <td className="px-4 py-2.5">
                    <span
                      className={kind === 'locations' ? 'rounded-md bg-surface-2 px-2 py-0.5 font-mono font-semibold text-text' : 'font-semibold text-text'}
                    >
                      {row.name}
                    </span>
                    {row.tag && <span className="ml-2 rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">{row.tag}</span>}
                    {row.isActive === false && <span className="badge ml-2 bg-surface-2 text-muted">Desactivado</span>}
                    {row.detail && <div className="mt-0.5 text-xs font-normal text-muted">{row.detail}</div>}
                  </td>
                  <td className="tabular px-3 py-2.5 text-right">{formatInt(row.productCount)}</td>
                  {extra && <td className="px-3 py-2.5">{extra.render(row)}</td>}
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1">
                      {extra && (
                        <button type="button" className="btn btn-secondary !min-h-8 !px-3 text-sm" onClick={() => extra.onAction(row)}>
                          {extra.actionLabel}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost !min-h-8 !px-3 text-sm"
                        onClick={() => (onEdit ? onEdit(row) : setDialog({ item: { id: row.id, name: row.name } }))}
                      >
                        {editLabel}
                      </button>
                      {rowActions?.(row)}
                      {row.isActive !== undefined && (
                        <button type="button" className="btn btn-ghost !min-h-8 !px-3 text-sm" onClick={() => toggle(row)} disabled={update.isPending}>
                          {row.isActive ? 'Desactivar' : 'Reactivar'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {failure && <LoadErrorRow colSpan={4} what={`la lista de ${title.toLowerCase()}`} error={failure.error} onRetry={failure.retry} />}
              {!loading && !failure && shown.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-muted">
                    No hay resultados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">
          Nada se borra: al desactivar algo deja de ofrecerse en los formularios, pero los productos que ya lo usan lo conservan.
        </p>
      </div>

      {dialog && <NameDialog kind={kind} noun={noun} newTitle={newTitle} item={dialog.item} onClose={() => setDialog(null)} />}
    </div>
  );
}
