import { useMemo, useState } from 'react';
import { DEFAULT_COVER_DAYS, bogotaDay } from '@maxi/shared';
import { Select, type Option } from '../../components/Select';
import { useCatalogs } from '../../lib/queries';
import { PRESETS, presetRange, rangeLabel, type PresetId } from './dashboardMath';
import { useDashboard } from './dashboardQueries';
import { BestSellersSection, IdleSection, RestockSection, SalesSection, StockByCategorySection, StockSection } from './sections';

/**
 * TABLERO (solo administrador): los números que ayudan a decidir. Una sola fila de filtros arriba (período y categoría) gobierna
 * todo lo de abajo, así todas las cifras cuadran entre sí. Al cambiar un filtro se ve lo anterior más tenue mientras llega lo nuevo.
 */
export function DashboardPage() {
  const today = bogotaDay(new Date());
  const [preset, setPreset] = useState<PresetId | 'custom'>('month');
  const [range, setRange] = useState(() => presetRange('month', today));
  const [categoryId, setCategoryId] = useState('');
  const [coverDays, setCoverDays] = useState<number>(DEFAULT_COVER_DAYS);
  const catalogs = useCatalogs();
  const categoryOptions = useMemo<Option[]>(
    () => (catalogs.data?.categories ?? []).map((c) => ({ value: c.id, label: c.name, inactive: c.isActive === false })),
    [catalogs.data],
  );
  const dashboard = useDashboard({ ...range, categoryId, coverDays });
  const data = dashboard.data;

  const choosePreset = (id: PresetId) => {
    setPreset(id);
    setRange(presetRange(id, today));
  };
  const setDay = (field: 'from' | 'to', value: string) => {
    if (!value) return;
    setPreset('custom');
    setRange((r) => {
      const next = { ...r, [field]: value > today ? today : value };
      // Si las fechas quedan al revés, la otra se mueve con ella (nunca un rango imposible).
      return next.from > next.to ? (field === 'from' ? { from: next.from, to: next.from } : { from: next.to, to: next.to }) : next;
    });
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold">Tablero</h1>
        <p className="text-muted">
          Los números del negocio para decidir mejor: cuánto vale la mercancía, cómo van las ventas, qué se vende más y qué conviene pedir.
        </p>
      </div>

      <div data-tour="dash-filters" className="card flex flex-wrap items-end gap-x-4 gap-y-3 p-4">
        <div className="min-w-0">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Período</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Atajos de período">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={preset === p.id}
                onClick={() => choosePreset(p.id)}
                className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                  preset === p.id ? 'border-brand-blue bg-brand-blue text-white' : 'border-line bg-surface text-text hover:border-accent hover:bg-accent-soft'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-end gap-2">
          <label className="text-sm">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Desde</span>
            <input type="date" className="input !w-40" value={range.from} max={today} onChange={(e) => setDay('from', e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Hasta</span>
            <input type="date" className="input !w-40" value={range.to} max={today} onChange={(e) => setDay('to', e.target.value)} />
          </label>
        </div>
        <div className="min-w-52">
          <label htmlFor="dash-category" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">
            Categoría
          </label>
          <Select id="dash-category" options={categoryOptions} value={categoryId} onChange={setCategoryId} emptyLabel="Todas las categorías" searchable />
        </div>
      </div>

      {data && (
        <p className="-mt-4 text-sm text-muted" aria-live="polite">
          {rangeLabel(data.range.from, data.range.to)} · {data.range.days} {data.range.days === 1 ? 'día' : 'días'}
          {data.category ? ` · ${data.category.name}` : ' · todas las categorías'}
          {dashboard.isFetching && ' · actualizando…'}
        </p>
      )}

      {dashboard.isError && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{dashboard.error.message}</p>}
      {dashboard.isPending && <div className="skeleton h-96 w-full" aria-label="Cargando el tablero" />}

      {data && (
        <div className={`space-y-10 transition-opacity ${dashboard.isPlaceholderData ? 'opacity-60' : ''}`}>
          <StockSection data={data} />
          <SalesSection data={data} />
          <BestSellersSection data={data} />
          <StockByCategorySection data={data} />
          <RestockSection data={data} coverDays={coverDays} onCoverDays={setCoverDays} />
          <IdleSection data={data} />
        </div>
      )}
    </div>
  );
}
