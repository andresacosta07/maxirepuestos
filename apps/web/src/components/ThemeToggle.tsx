import { useTheme } from '../theme/useTheme';
import { MoonIcon, SunIcon } from './Icons';

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const toDark = theme === 'light';
  const label = toDark ? 'Cambiar a tema oscuro' : 'Cambiar a tema claro';

  return (
    <button type="button" onClick={toggle} className="btn btn-secondary !px-3" aria-label={label} title={label} data-tour="theme">
      {toDark ? <MoonIcon /> : <SunIcon />}
      <span className="hidden sm:inline">{toDark ? 'Oscuro' : 'Claro'}</span>
    </button>
  );
}
