import { useLayoutEffect, useState, type ComponentType } from 'react';
import { APP_NAME, ROLE_LABELS, type Role } from '@maxi/shared';
import { ChangePinDialog } from '../features/users/UserDialogs';
import { useAuth, useUser } from '../lib/auth';
import { routeHref, type Route } from '../lib/route';
import { useTheme } from '../theme/useTheme';
import {
  BookIcon,
  BoxIcon,
  CashIcon,
  ChartIcon,
  ClipboardIcon,
  HistoryIcon,
  KeyIcon,
  LogoutIcon,
  MoonIcon,
  SettingsIcon,
  SidebarIcon,
  SunIcon,
  TagIcon,
  TruckIcon,
} from './Icons';

type IconComponent = ComponentType<{ size?: number }>;

interface Item {
  route: Route;
  label: string;
  Icon: IconComponent;
  /** Who sees this entry (the API enforces it too; hiding it is only for tidiness). */
  roles: readonly Role[];
  tour?: string;
}

const ITEMS: readonly Item[] = [
  { route: 'inventario', label: 'Inventario', Icon: BoxIcon, roles: ['ADMIN'] },
  { route: 'pedidos', label: 'Pedidos', Icon: TruckIcon, roles: ['ADMIN'], tour: 'nav-orders' },
  { route: 'historial', label: 'Historial', Icon: HistoryIcon, roles: ['ADMIN'] },
  { route: 'ventas', label: 'Ventas', Icon: TagIcon, roles: ['ADMIN', 'VENDEDOR'] },
  { route: 'caja', label: 'Cierre de caja', Icon: CashIcon, roles: ['ADMIN'] },
  { route: 'pagos', label: 'Cuentas por pagar', Icon: ClipboardIcon, roles: ['ADMIN'] },
  { route: 'tablero', label: 'Tablero', Icon: ChartIcon, roles: ['ADMIN'] },
  { route: 'libro', label: 'Libro fiscal', Icon: BookIcon, roles: ['ADMIN'] },
  { route: 'configuracion', label: 'Configuración', Icon: SettingsIcon, roles: ['ADMIN'] },
];

const PINNED_KEY = 'maxi.nav.pinned';
/** CSS variable with the width the menu takes from the page (used by BottomBar). */
const NAV_WIDTH_VAR = '--nav-width';

function readPinned(): boolean {
  try {
    return localStorage.getItem(PINNED_KEY) !== '0';
  } catch {
    return true;
  }
}

function savePinned(value: boolean): void {
  try {
    localStorage.setItem(PINNED_KEY, value ? '1' : '0');
  } catch {
    /* storage blocked: the menu simply starts fixed next time */
  }
}

export function Logo({ className }: { className: string }) {
  return (
    <>
      <img src="/logo-horizontal-color.png" alt={APP_NAME} className={`logo-for-light ${className}`} />
      <img src="/logo-horizontal.png" alt={APP_NAME} className={`logo-for-dark ${className}`} />
    </>
  );
}

/** Text that fades out when the menu is a narrow rail (it stays in the page for screen readers). */
/** The icon tiles shared by the main menu, the account actions and Configuración's menu (one visual language). */
export const ICON_TILE = 'relative grid h-8 w-8 shrink-0 place-items-center rounded-lg transition-colors';
// Light mode: the brand blue. Dark mode: the brand red (it stands out better on the dark background).
export const ICON_TILE_ACTIVE = 'bg-accent text-white shadow-card dark:bg-primary';
/** The background of the current option (light blue / soft red in dark mode). */
export const ROW_ACTIVE = 'bg-accent-soft font-semibold text-text dark:bg-primary/15';
export const ICON_TILE_IDLE = 'bg-surface-2 text-muted group-hover:text-accent';

const label = (expanded: boolean) => `overflow-hidden whitespace-nowrap transition-opacity duration-200 ${expanded ? 'opacity-100' : 'opacity-0'}`;

export interface PendingCount {
  urgent: number;
  info: number;
}

/** Bills late (red) or due within a few days (amber): a reminder before the deadline. */
export interface BillAlerts {
  overdue: number;
  dueSoon: number;
}

interface LinksProps {
  route: Route;
  /** Products still to order: red = with a supplier (an alert); blue = without one (information, they rarely rotate). */
  pending: PendingCount;
  bills: BillAlerts;
  expanded: boolean;
  onNavigate?: () => void;
}

type BadgeTone = 'danger' | 'warn' | 'info';
interface Badge {
  count: number;
  tone: BadgeTone;
  title: string;
}

const BADGE_CLASSES: Record<BadgeTone, string> = {
  danger: 'bg-primary text-white',
  warn: 'bg-warn-soft text-warn',
  info: 'bg-accent-soft text-accent',
};
const DOT_CLASSES: Record<BadgeTone, string> = { danger: 'bg-primary', warn: 'bg-warn', info: 'bg-accent' };

function badgesOf(target: Route, pending: PendingCount, bills: BillAlerts): Badge[] {
  const list: Badge[] =
    target === 'pedidos'
      ? [
          { count: pending.urgent, tone: 'danger', title: 'productos por pedir por ventas recientes' },
          { count: pending.info, tone: 'info', title: 'productos sin proveedor (solo informativo)' },
        ]
      : target === 'pagos'
        ? [
            { count: bills.overdue, tone: 'danger', title: 'facturas vencidas' },
            { count: bills.dueSoon, tone: 'warn', title: 'facturas por vencer en los próximos días' },
          ]
        : [];
  return list.filter((b) => b.count > 0);
}

export function NavLinks({ route, pending, bills, expanded, onNavigate }: LinksProps) {
  const { role } = useUser();
  return (
    <nav aria-label="Principal" className="flex flex-col gap-1 text-sm">
      {ITEMS.filter((item) => item.roles.includes(role)).map(({ route: target, label: text, Icon, tour }) => {
        const active = route === target;
        const badges = badgesOf(target, pending, bills);
        const first = badges[0];
        return (
          <a
            key={target}
            href={routeHref(target)}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            title={expanded ? undefined : text}
            data-tour={tour}
            className={`group relative flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors ${active ? ROW_ACTIVE : 'text-text/80 hover:bg-surface-2 hover:text-text'}`}
          >
            {/* Same look as Configuración's menu: the icon in a small tile, filled when it is the current screen. */}
            <span className={`${ICON_TILE} ${active ? ICON_TILE_ACTIVE : ICON_TILE_IDLE}`}>
              <Icon size={18} />
              {first && !expanded && (
                <span aria-hidden="true" className={`absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full ring-2 ring-surface ${DOT_CLASSES[first.tone]}`} />
              )}
            </span>
            <span className={`flex-1 ${label(expanded)}`}>{text}</span>
            {badges.map((b) => (
              <span
                key={b.tone}
                className={`tabular rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE_CLASSES[b.tone]} ${label(expanded)}`}
                aria-label={`${b.count} ${b.title}`}
                title={`${b.count} ${b.title}`}
              >
                {b.count}
              </span>
            ))}
          </a>
        );
      })}
    </nav>
  );
}

const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');

const accountButton = 'group flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-sm text-text/80 transition-colors hover:bg-surface-2 hover:text-text';

/** Who is signed in, with «Cambiar mi PIN» and «Cerrar sesión». Used in the side menu and in the phone drawer. */
export function AccountActions({ expanded }: { expanded: boolean }) {
  const user = useUser();
  const { logout } = useAuth();
  const [changingPin, setChangingPin] = useState(false);
  const { theme, toggle } = useTheme();
  const toDark = theme === 'light';
  const themeLabel = toDark ? 'Tema oscuro' : 'Tema claro';

  return (
    <div className="flex flex-col gap-1 border-t border-line pt-3">
      {/* The theme lives here (not above the pages): it is used rarely and must not push the content down. */}
      <button
        type="button"
        className={accountButton}
        onClick={toggle}
        title={expanded ? undefined : themeLabel}
        aria-label={toDark ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro'}
        data-tour="theme"
      >
        <span className={`${ICON_TILE} ${ICON_TILE_IDLE}`}>{toDark ? <MoonIcon size={18} /> : <SunIcon size={18} />}</span>
        <span className={label(expanded)}>{themeLabel}</span>
      </button>
      <div className="flex items-center gap-3 px-2 py-1" title={`${user.name} · ${ROLE_LABELS[user.role]}`}>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent" aria-hidden="true">
          {initialsOf(user.name)}
        </span>
        <span className={`min-w-0 flex-1 ${label(expanded)}`}>
          <span className="block truncate text-sm font-semibold">{user.name}</span>
          <span className="block text-xs text-muted">{ROLE_LABELS[user.role]}</span>
        </span>
      </div>
      <button type="button" className={accountButton} onClick={() => setChangingPin(true)} title={expanded ? undefined : 'Cambiar mi PIN'}>
        <span className={`${ICON_TILE} ${ICON_TILE_IDLE}`}>
          <KeyIcon size={18} />
        </span>
        <span className={label(expanded)}>Cambiar mi PIN</span>
      </button>
      <button type="button" className={accountButton} onClick={() => void logout()} title={expanded ? undefined : 'Cerrar sesión'}>
        <span className={`${ICON_TILE} ${ICON_TILE_IDLE}`}>
          <LogoutIcon size={18} />
        </span>
        <span className={label(expanded)}>Cerrar sesión</span>
      </button>
      {changingPin && <ChangePinDialog onClose={() => setChangingPin(false)} />}
    </div>
  );
}
export type ApiState = 'cargando' | 'conectada' | 'error';

export function ApiStatus({ state, expanded }: { state: ApiState; expanded: boolean }) {
  const dot = state === 'conectada' ? 'bg-ok animate-pulse-dot' : state === 'error' ? 'bg-danger' : 'bg-muted';
  const text = state === 'conectada' ? 'Sistema conectado' : state === 'error' ? 'Sin conexión con el servidor' : 'Conectando…';
  return (
    <p className="flex items-center gap-3 px-2 text-xs text-muted" role="status" title={text}>
      <span className="grid h-8 w-8 shrink-0 place-items-center">
        <span className={`inline-block h-2.5 w-2.5 rounded-full ${dot}`} />
      </span>
      <span className={label(expanded)}>{text}</span>
    </p>
  );
}

interface SidebarProps {
  route: Route;
  pending: PendingCount;
  bills: BillAlerts;
  api: ApiState;
}

/**
 * Desktop menu. "Fijo": always open. Recogido: a narrow icon rail that opens over the page while the mouse
 * (or the keyboard focus) is on it, so the content never jumps.
 */
export function Sidebar({ route, pending, bills, api }: SidebarProps) {
  const [pinned, setPinned] = useState(readPinned);
  const [hover, setHover] = useState(false);
  const expanded = pinned || hover;

  // The width the menu takes from the page (not the hover overlay): bars fixed at the bottom start right after it.
  useLayoutEffect(() => {
    document.documentElement.style.setProperty(NAV_WIDTH_VAR, pinned ? '16rem' : '4.5rem');
  }, [pinned]);

  function togglePinned() {
    setPinned((value) => {
      savePinned(!value);
      return !value;
    });
  }

  return (
    <div className={`relative hidden shrink-0 transition-[width] duration-300 ease-out md:block ${pinned ? 'w-64' : 'w-[4.5rem]'}`}>
      <aside
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setHover(false)}
        data-expanded={expanded}
        className={`fixed inset-y-0 left-0 z-30 flex flex-col justify-between gap-6 overflow-y-auto overflow-x-hidden overscroll-contain border-r border-line bg-surface px-3 pb-4 pt-6 [scrollbar-width:thin] transition-[width,box-shadow] [@media(max-height:820px)]:gap-3 [@media(max-height:820px)]:pt-4 duration-300 ease-out ${expanded ? 'w-64' : 'w-[4.5rem]'} ${expanded && !pinned ? 'shadow-pop' : ''}`}
      >
        {/* En pantallas bajas el menú se compacta y, si aun así no cabe, tiene su propio scroll (antes «Cerrar sesión» quedaba oculto). */}
        <div className="flex flex-col gap-8 [@media(max-height:820px)]:gap-4">
          {/* Same height as the toolbar buttons (h-10) so the logo lines up with them. */}
          <div className="flex h-10 items-center px-1">
            {expanded ? <Logo className="w-full" /> : <img src="/icono-sin-fondo.png" alt={APP_NAME} className="mx-auto h-9 w-9 object-contain" />}
          </div>
          <NavLinks route={route} pending={pending} bills={bills} expanded={expanded} />
        </div>

        <div className="flex flex-col gap-3">
          <AccountActions expanded={expanded} />
          <button
            type="button"
            onClick={togglePinned}
            aria-pressed={pinned}
            title={pinned ? 'Ocultar el menú (se abre al pasar el mouse)' : 'Fijar el menú abierto'}
            className={accountButton}
          >
            <span className={`${ICON_TILE} ${ICON_TILE_IDLE}`}>
              <SidebarIcon size={18} />
            </span>
            <span className={label(expanded)}>{pinned ? 'Ocultar menú' : 'Fijar menú'}</span>
          </button>
          <ApiStatus state={api} expanded={expanded} />
        </div>
      </aside>
    </div>
  );
}
