import { useState, type FormEvent, type ReactNode } from 'react';
import { newPinSchema, usernameSchema } from '@maxi/shared';
import { Logo } from '../../components/Sidebar';
import { PinField } from '../../components/PinField';
import { ThemeToggle } from '../../components/ThemeToggle';
import { useAuth } from '../../lib/auth';

const LAST_USER_KEY = 'maxi.auth.lastUser';

function rememberedUser(): string {
  try {
    return localStorage.getItem(LAST_USER_KEY) ?? '';
  } catch {
    return '';
  }
}

function rememberUser(username: string): void {
  try {
    localStorage.setItem(LAST_USER_KEY, username);
  } catch {
    /* storage blocked: the name is simply asked again next time */
  }
}

/** Full-screen frame of the screens shown before signing in. */
function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <div className="card animate-pop-in w-full max-w-sm space-y-6 p-6 sm:p-8">
        <Logo className="mx-auto h-8 w-auto" />
        <div className="text-center">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-muted">{subtitle}</p>
        </div>
        {children}
      </div>
    </main>
  );
}

function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
      {message}
    </p>
  );
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : 'No se pudo completar la operación. Intenta de nuevo.');

export function LoginScreen({ notice }: { notice?: string }) {
  const { login } = useAuth();
  const [username, setUsername] = useState(rememberedUser);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !username.trim() || pin.length < 4) return;
    setBusy(true);
    setError(null);
    try {
      await login({ username: username.trim().toLowerCase(), pin });
      rememberUser(username.trim().toLowerCase());
    } catch (e) {
      setError(messageOf(e));
      setPin('');
      setBusy(false);
    }
  }

  return (
    <AuthFrame title="Iniciar sesión" subtitle="Escribe tu usuario y tu PIN.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {notice && !error && <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm font-medium text-warn">{notice}</p>}
        <div>
          <label htmlFor="login-user" className="mb-1 block text-sm font-semibold">
            Usuario
          </label>
          <input
            id="login-user"
            className="input"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={20}
            autoFocus={username === ''}
          />
        </div>
        <PinField id="login-pin" label="PIN" value={pin} onChange={setPin} autoFocus={username !== ''} />
        <ErrorLine message={error} />
        <button type="submit" className="btn btn-primary w-full" disabled={busy || !username.trim() || pin.length < 4}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
        <p className="text-center text-xs text-muted">¿Olvidaste tu PIN? Pídele a un administrador que lo restablezca.</p>
      </form>
    </AuthFrame>
  );
}

/** The first time the system is used: create the administrator account. */
export function SetupScreen() {
  const { setup } = useAuth();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pinCheck = pin === '' ? null : newPinSchema.safeParse(pin);
  const userCheck = username === '' ? null : usernameSchema.safeParse(username);
  const problem =
    name.trim().length < 2
      ? 'Escribe tu nombre.'
      : userCheck && !userCheck.success
        ? (userCheck.error.issues[0]?.message ?? 'Usuario no válido')
        : !userCheck
          ? 'Elige un usuario.'
          : !pinCheck
            ? 'Elige un PIN.'
            : !pinCheck.success
              ? (pinCheck.error.issues[0]?.message ?? 'PIN no válido')
              : again !== pin
                ? 'Los dos PIN deben ser iguales.'
                : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || problem) return;
    setBusy(true);
    setError(null);
    try {
      await setup({ name: name.trim(), username: username.trim().toLowerCase(), pin });
      rememberUser(username.trim().toLowerCase());
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return (
    <AuthFrame title="Bienvenido" subtitle="Crea la cuenta del administrador. Es la que podrá crear a los demás usuarios.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <label htmlFor="setup-name" className="mb-1 block text-sm font-semibold">
            Tu nombre
          </label>
          <input id="setup-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" autoFocus />
        </div>
        <div>
          <label htmlFor="setup-user" className="mb-1 block text-sm font-semibold">
            Usuario
          </label>
          <input
            id="setup-user"
            className="input"
            value={username}
            onChange={(e) => setUsername(e.target.value.toLowerCase())}
            maxLength={20}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
          />
          <p className="mt-1 text-xs text-muted">Con este nombre entrarás (3 a 20 letras minúsculas o números, sin espacios).</p>
        </div>
        <PinField id="setup-pin" label="PIN" value={pin} onChange={setPin} autoComplete="new-password" hint="De 4 a 6 números. Evita 1234 o 1111." />
        <PinField id="setup-pin2" label="Repite el PIN" value={again} onChange={setAgain} autoComplete="new-password" />
        {problem && (name || username || pin || again) && <p className="text-xs text-muted">{problem}</p>}
        <ErrorLine message={error} />
        <button type="submit" className="btn btn-primary w-full" disabled={busy || problem !== null}>
          {busy ? 'Creando…' : 'Crear administrador y entrar'}
        </button>
      </form>
    </AuthFrame>
  );
}

export function LoadingScreen() {
  return (
    <main className="grid min-h-screen place-items-center">
      <div className="space-y-3 text-center" role="status">
        <Logo className="mx-auto h-8 w-auto opacity-80" />
        <p className="text-sm text-muted">Cargando…</p>
      </div>
    </main>
  );
}

export function OfflineScreen() {
  const { reload } = useAuth();
  return (
    <AuthFrame title="Sin conexión" subtitle="No se pudo hablar con el servidor.">
      <p className="text-sm text-muted">
        Revisa que el computador del taller esté encendido y la aplicación abierta (la ventana de MAXIREPUESTOS), y que estés en la misma red.
      </p>
      <button type="button" className="btn btn-primary w-full" onClick={reload}>
        Reintentar
      </button>
    </AuthFrame>
  );
}
