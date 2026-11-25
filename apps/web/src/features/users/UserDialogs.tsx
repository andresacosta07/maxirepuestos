import { useState, type FormEvent } from 'react';
import { ROLES, ROLE_LABELS, newPinSchema, usernameSchema, type Role } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { PinField } from '../../components/PinField';
import { useToast } from '../../components/Toast';
import { useChangeOwnPin, useUserActions, type UserRow } from './userQueries';

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : 'No se pudo completar la operación.');

/** The first problem with a new PIN and its repetition, or null. */
function pinProblem(pin: string, again: string): string | null {
  if (pin === '') return 'Elige un PIN.';
  const check = newPinSchema.safeParse(pin);
  if (!check.success) return check.error.issues[0]?.message ?? 'PIN no válido';
  return again === pin ? null : 'Los dos PIN deben ser iguales.';
}

function RoleSelect({ value, onChange }: { value: Role; onChange: (role: Role) => void }) {
  return (
    <div>
      <label htmlFor="ud-role" className="mb-1 block text-sm font-semibold">
        Rol
      </label>
      <select id="ud-role" className="input" value={value} onChange={(e) => onChange(e.target.value as Role)}>
        {ROLES.map((role) => (
          <option key={role} value={role}>
            {ROLE_LABELS[role]}
          </option>
        ))}
      </select>
      <p className="mt-1 text-xs text-muted">
        {value === 'ADMIN' ? 'El administrador puede hacer todo, incluido crear usuarios.' : 'El vendedor solo entra al módulo de ventas.'}
      </p>
    </div>
  );
}

const footerOf = (formId: string, busy: boolean, disabled: boolean, onClose: () => void, label = 'Guardar') => (
  <>
    <button type="button" className="btn btn-ghost" onClick={onClose}>
      Cancelar
    </button>
    <button type="submit" form={formId} className="btn btn-primary" disabled={busy || disabled}>
      {busy ? 'Guardando…' : label}
    </button>
  </>
);

const ErrorLine = ({ message }: { message: string | null }) =>
  message ? (
    <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
      {message}
    </p>
  ) : null;

/** Create a user, or edit the name and role of an existing one (the username and the PIN are never edited here). */
export function UserDialog({ user, onClose }: { user?: UserRow; onClose: () => void }) {
  const { create, update } = useUserActions();
  const toast = useToast();
  const [name, setName] = useState(user?.name ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [role, setRole] = useState<Role>(user?.role ?? 'VENDEDOR');
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const mutation = user ? update : create;

  const usernameCheck = usernameSchema.safeParse(username);
  const problem =
    name.trim().length < 2
      ? 'Escribe el nombre.'
      : user
        ? null
        : !usernameCheck.success
          ? 'Elige un usuario (3 a 20 letras minúsculas o números).'
          : pinProblem(pin, again);
  const unchanged = user !== undefined && name.trim() === user.name && role === user.role;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (problem || unchanged || mutation.isPending) return;
    setError(null);
    const done = () => {
      toast('success', user ? 'Usuario actualizado' : 'Usuario creado');
      onClose();
    };
    if (user) update.mutate({ id: user.id, body: { name: name.trim(), role } }, { onSuccess: done, onError: (e) => setError(messageOf(e)) });
    else create.mutate({ name: name.trim(), username: username.trim().toLowerCase(), role, pin }, { onSuccess: done, onError: (e) => setError(messageOf(e)) });
  }

  return (
    <Dialog
      title={user ? 'Editar usuario' : 'Nuevo usuario'}
      onClose={onClose}
      footer={footerOf('user-form', mutation.isPending, !!problem || unchanged, onClose)}
    >
      <form id="user-form" onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <label htmlFor="ud-name" className="mb-1 block text-sm font-semibold">
            Nombre
          </label>
          <input id="ud-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} data-autofocus />
        </div>
        {!user && (
          <div>
            <label htmlFor="ud-user" className="mb-1 block text-sm font-semibold">
              Usuario
            </label>
            <input
              id="ud-user"
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
              maxLength={20}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
            <p className="mt-1 text-xs text-muted">Con este nombre entrará. No se puede cambiar después.</p>
          </div>
        )}
        <RoleSelect value={role} onChange={setRole} />
        {!user && (
          <>
            <PinField
              id="ud-pin"
              label="PIN inicial"
              value={pin}
              onChange={setPin}
              autoComplete="new-password"
              hint="De 4 a 6 números. Después la persona puede cambiarlo."
            />
            <PinField id="ud-pin2" label="Repite el PIN" value={again} onChange={setAgain} autoComplete="new-password" />
          </>
        )}
        {problem && <p className="text-xs text-muted">{problem}</p>}
        <ErrorLine message={error} />
      </form>
    </Dialog>
  );
}

/** An administrator sets a new PIN for someone (also unlocks them and closes their sessions). */
export function ResetPinDialog({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const { resetPin } = useUserActions();
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const problem = pinProblem(pin, again);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (problem || resetPin.isPending) return;
    setError(null);
    resetPin.mutate(
      { id: user.id, pin },
      {
        onSuccess: () => {
          toast('success', `PIN de ${user.name} restablecido. Entrégaselo en persona.`);
          onClose();
        },
        onError: (e) => setError(messageOf(e)),
      },
    );
  }

  return (
    <Dialog
      title={`Restablecer el PIN de ${user.name}`}
      onClose={onClose}
      footer={footerOf('reset-pin-form', resetPin.isPending, !!problem, onClose, 'Restablecer')}
    >
      <form id="reset-pin-form" onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-muted">
          La sesión abierta de esa persona se cierra y, si estaba bloqueada, se desbloquea. Dile su PIN nuevo en persona (no por mensaje).
        </p>
        <PinField id="rp-pin" label="PIN nuevo" value={pin} onChange={setPin} autoComplete="new-password" autoFocus />
        <PinField id="rp-pin2" label="Repite el PIN" value={again} onChange={setAgain} autoComplete="new-password" />
        {problem && pin !== '' && <p className="text-xs text-muted">{problem}</p>}
        <ErrorLine message={error} />
      </form>
    </Dialog>
  );
}

/** Anyone changes their own PIN (it asks for the current one). */
export function ChangePinDialog({ onClose }: { onClose: () => void }) {
  const change = useChangeOwnPin();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const problem = current.length < 4 ? 'Escribe tu PIN actual.' : pinProblem(pin, again);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (problem || change.isPending) return;
    setError(null);
    change.mutate(
      { currentPin: current, newPin: pin },
      {
        onSuccess: () => {
          toast('success', 'Tu PIN cambió. Si tenías la sesión abierta en otro equipo, allá se cerró.');
          onClose();
        },
        onError: (e) => setError(messageOf(e)),
      },
    );
  }

  return (
    <Dialog title="Cambiar mi PIN" onClose={onClose} footer={footerOf('change-pin-form', change.isPending, !!problem, onClose, 'Cambiar PIN')}>
      <form id="change-pin-form" onSubmit={submit} className="space-y-4" noValidate>
        <PinField id="cp-current" label="PIN actual" value={current} onChange={setCurrent} autoFocus />
        <PinField id="cp-pin" label="PIN nuevo" value={pin} onChange={setPin} autoComplete="new-password" hint="De 4 a 6 números. Evita 1234 o 1111." />
        <PinField id="cp-pin2" label="Repite el PIN nuevo" value={again} onChange={setAgain} autoComplete="new-password" />
        {problem && pin !== '' && <p className="text-xs text-muted">{problem}</p>}
        <ErrorLine message={error} />
      </form>
    </Dialog>
  );
}
