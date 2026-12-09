import { useMemo, useState } from 'react';
import {
  ArrowUpIcon,
  ArrowsIcon,
  BankIcon,
  CashIcon,
  DatabaseIcon,
  LayersIcon,
  PinIcon,
  TagIcon,
  TruckIcon,
  UsersIcon,
  WrenchIcon,
} from '../../components/Icons';
import { formatPct } from '../../lib/format';
import { useCatalogs, useRules } from '../../lib/queries';
import type { Supplier } from '../../lib/types';
import { CatalogTab, type CatalogRow } from './CatalogTab';
import { CategoryRulesDialog } from './CategoryRulesDialog';
import { SupplierDialog } from './SupplierDialog';
import { UsersTab } from '../users/UsersTab';
import { BackupsTab } from './BackupsTab';
import { SettingsNav, type SettingsSection } from './SettingsNav';
import { AccountsTab, MechanicsTab } from './SalesConfigTabs';
import { PricingTab } from './PricingTab';
import { DiscountDialog, MarginDialog } from './ValueDialogs';

type TabId = 'pricing' | 'categories' | 'suppliers' | 'brands' | 'positions' | 'sides' | 'locations' | 'mechanics' | 'accounts' | 'users' | 'backups';

const SECTIONS: ReadonlyArray<SettingsSection<TabId>> = [
  { title: 'Precios', items: [{ id: 'pricing', label: 'Cálculo del precio', icon: <CashIcon size={17} /> }] },
  {
    title: 'Inventario',
    items: [
      { id: 'categories', label: 'Categorías', icon: <LayersIcon size={17} /> },
      { id: 'suppliers', label: 'Proveedores', icon: <TruckIcon size={17} /> },
      { id: 'brands', label: 'Marcas', icon: <TagIcon size={17} /> },
      { id: 'positions', label: 'Posiciones', icon: <ArrowUpIcon size={17} /> },
      { id: 'sides', label: 'Lados', icon: <ArrowsIcon size={17} /> },
      { id: 'locations', label: 'Ubicaciones', icon: <PinIcon size={17} /> },
    ],
  },
  {
    title: 'Ventas y caja',
    items: [
      { id: 'mechanics', label: 'Mecánicos', icon: <WrenchIcon size={17} /> },
      { id: 'accounts', label: 'Cuentas', icon: <BankIcon size={17} /> },
    ],
  },
  {
    title: 'Sistema',
    items: [
      { id: 'users', label: 'Usuarios', icon: <UsersIcon size={17} /> },
      { id: 'backups', label: 'Copias de seguridad', icon: <DatabaseIcon size={17} /> },
    ],
  },
];

export function SettingsPage() {
  const [tab, setTab] = useState<TabId>('pricing');
  const [margin, setMargin] = useState<CatalogRow | null>(null);
  const [discount, setDiscount] = useState<CatalogRow | null>(null);
  const [supplierDialog, setSupplierDialog] = useState<{ supplier?: Supplier } | null>(null);
  const [rulesFor, setRulesFor] = useState<string | null>(null);
  const catalogs = useCatalogs();
  const rules = useRules();
  const loading = catalogs.isPending;
  const failure = catalogs.isError ? { error: catalogs.error, retry: () => void catalogs.refetch() } : null;

  const categoryMargins = useMemo(() => new Map((rules.data?.categories ?? []).map((c) => [c.categoryId, c.marginPct])), [rules.data]);
  const supplierDiscounts = useMemo(() => new Map((rules.data?.suppliers ?? []).map((s) => [s.supplierId, s.discountPct])), [rules.data]);
  const generalMargin = rules.data?.general?.marginPct ?? 0;

  const categoryRows: CatalogRow[] = (catalogs.data?.categories ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    productCount: c.productCount,
    isActive: c.isActive,
    tag: c.skuPrefix,
    detail:
      c.requiresPosition || c.requiresSide ? (
        <>Exige: {[c.requiresPosition && 'posición', c.requiresSide && 'lado'].filter(Boolean).join(' y ')}</>
      ) : (
        'No exige posición ni lado'
      ),
  }));
  const supplierRows: CatalogRow[] = (catalogs.data?.suppliers ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    productCount: s.productCount,
    isActive: s.isActive,
    detail:
      s.email && s.phone && s.contactName ? (
        `${s.prepaid ? 'De contado · ' : ''}${s.contactName} · ${s.phone} · ${s.email}`
      ) : (
        <span className="font-semibold text-warn">Faltan datos de contacto: edítalo para completarlos</span>
      ),
  }));
  const brandRows: CatalogRow[] = (catalogs.data?.brands ?? []).map((b) => ({ id: b.id, name: b.name, productCount: b.productCount, isActive: b.isActive }));
  const positionRows: CatalogRow[] = (catalogs.data?.positions ?? []).map((x) => ({
    id: x.id,
    name: x.name,
    productCount: x.productCount,
    isActive: x.isActive,
  }));
  const sideRows: CatalogRow[] = (catalogs.data?.sides ?? []).map((x) => ({ id: x.id, name: x.name, productCount: x.productCount, isActive: x.isActive }));
  const locationRows: CatalogRow[] = (catalogs.data?.locations ?? []).map((l) => ({
    id: l.id,
    name: l.code,
    productCount: l.productCount,
    isActive: l.isActive,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Configuración</h1>
        <p className="text-muted">
          Los valores con los que se calcula el precio de venta y las listas que usa el sistema (categorías, proveedores, marcas, posiciones, lados y
          ubicaciones).
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <aside data-tour="settings-tabs" className="lg:sticky lg:top-6 lg:self-start">
          <SettingsNav sections={SECTIONS} active={tab} onChange={setTab} />
        </aside>

        <section aria-label={SECTIONS.flatMap((s) => s.items).find((i) => i.id === tab)?.label} className="min-w-0">
          {tab === 'pricing' && <PricingTab />}

          {tab === 'categories' && (
            <CatalogTab
              kind="categories"
              title="Categorías"
              noun="categoría"
              newTitle="Nueva categoría"
              intro="Las categorías agrupan los productos y definen el prefijo de su SKU (ej. AMO-000123). Cada una puede tener su propia utilidad; si no, usa la general."
              rows={categoryRows}
              loading={loading}
              failure={failure}
              rowActions={(row) => (
                <button type="button" className="btn btn-ghost !min-h-8 !px-3 text-sm" onClick={() => setRulesFor(row.id)}>
                  Posición y lado
                </button>
              )}
              extra={{
                header: 'Utilidad',
                render: (row) =>
                  categoryMargins.has(row.id) ? (
                    <strong className="text-text">{formatPct(categoryMargins.get(row.id) as number)}</strong>
                  ) : (
                    <span className="text-muted">General ({formatPct(generalMargin)})</span>
                  ),
                actionLabel: 'Utilidad',
                onAction: setMargin,
              }}
            />
          )}

          {tab === 'suppliers' && (
            <CatalogTab
              kind="suppliers"
              title="Proveedores"
              noun="proveedor"
              newTitle="Nuevo proveedor"
              intro="Cada proveedor tiene su descuento: se aplica al precio bruto de todos sus productos. Los productos sin proveedor no tienen descuento."
              rows={supplierRows}
              loading={loading}
              failure={failure}
              onNew={() => setSupplierDialog({})}
              onEdit={(row) => setSupplierDialog({ supplier: catalogs.data?.suppliers.find((s) => s.id === row.id) })}
              editLabel="Editar"
              extra={{
                header: 'Descuento',
                render: (row) =>
                  supplierDiscounts.has(row.id) ? (
                    <strong className="text-text">{formatPct(supplierDiscounts.get(row.id) as number)}</strong>
                  ) : (
                    <span className="text-muted">Sin descuento</span>
                  ),
                actionLabel: 'Descuento',
                onAction: setDiscount,
              }}
            />
          )}

          {tab === 'brands' && (
            <CatalogTab
              kind="brands"
              title="Marcas"
              noun="marca"
              newTitle="Nueva marca"
              intro="Las marcas de los repuestos. Aparecen como lista desplegable en el producto; si importas un Excel con una marca nueva, se crea sola."
              rows={brandRows}
              loading={loading}
              failure={failure}
            />
          )}

          {tab === 'positions' && (
            <CatalogTab
              kind="positions"
              title="Posiciones"
              noun="posición"
              newTitle="Nueva posición"
              intro="Dónde va la pieza en el vehículo (ej. Delantera, Trasera). Aparece como lista desplegable al crear o editar un producto."
              rows={positionRows}
              loading={loading}
              failure={failure}
            />
          )}

          {tab === 'sides' && (
            <CatalogTab
              kind="sides"
              title="Lados"
              noun="lado"
              newTitle="Nuevo lado"
              intro="Qué lado del vehículo (ej. IZQ, DER, IZQ/DER). Aparece como lista desplegable al crear o editar un producto."
              rows={sideRows}
              loading={loading}
              failure={failure}
            />
          )}

          {tab === 'mechanics' && <MechanicsTab />}

          {tab === 'accounts' && <AccountsTab />}

          {tab === 'users' && <UsersTab />}

          {tab === 'backups' && <BackupsTab />}

          {tab === 'locations' && (
            <CatalogTab
              kind="locations"
              title="Ubicaciones"
              noun="ubicación"
              newTitle="Nueva ubicación"
              intro="Los códigos de ubicación en la bodega (ej. M8, PE4). Son solo una referencia para encontrar el producto: el stock no se reparte por ubicación."
              rows={locationRows}
              loading={loading}
              failure={failure}
            />
          )}
        </section>
      </div>

      {margin && rules.data?.general && (
        <MarginDialog
          categoryId={margin.id}
          name={margin.name}
          current={categoryMargins.get(margin.id) ?? null}
          general={rules.data.general.marginPct}
          onClose={() => setMargin(null)}
        />
      )}
      {supplierDialog && <SupplierDialog supplier={supplierDialog.supplier} onClose={() => setSupplierDialog(null)} />}
      {rulesFor && catalogs.data && (
        <CategoryRulesDialog
          category={catalogs.data.categories.find((c) => c.id === rulesFor) ?? catalogs.data.categories[0]!}
          onClose={() => setRulesFor(null)}
        />
      )}
      {discount && (
        <DiscountDialog supplierId={discount.id} name={discount.name} current={supplierDiscounts.get(discount.id) ?? null} onClose={() => setDiscount(null)} />
      )}
    </div>
  );
}
