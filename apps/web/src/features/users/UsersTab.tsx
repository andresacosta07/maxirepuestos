import { useState } from 'react';
import { LoadErrorRow } from '../../components/LoadError';
import { ROLE_LABELS } from '@maxi/shared';
import { PlusIcon } from '../../components/Icons';
import { useToast } from '../../components/Toast';
import { useUser } from '../../lib/auth';
import { formatDateTime } from '../../lib/format';
import { ResetPinDialog, UserDialog } from './UserDialogs';
import { useUserActions, useUsers, type UserRow } from './userQueries';

type Dialog = { kind: 'new' } | { kind: 'edit'; user: UserRow } | { kind: 'pin'; user: UserRow };

/** Configuración › Usuarios (administrators only): who can sign in, with which role, and PIN resets. */
export function UsersTab() {
  const me = useUser();
  const users = useUsers();
  const { update } = useUserActions();
  const toast = useToast();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggle(user: UserRow) {
    setError(null);
    update.mutate(
      { id: user.id, body: { isActive: !user.isActive } },
      {
        onSuccess: () => toast('success', user.isActive ? 'Usuario desactivado: ya no puede entrar.' : 'Usuario reactivado'),
        onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo completar la operación.'),
      },
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          Las personas que pueden entrar al sistema. El <strong className="text-text">administrador</strong> puede hacer todo; el{' '}
          <strong className="text-text">vendedor</strong> solo entra a ventas. Cada persona entra con su usuario y un PIN de 4 a 6 números; tras 5 PIN
          equivocados se bloquea 10 minutos, si vuelve a pasar 30 y luego 60 (al entrar bien o con un PIN nuevo vuelve a empezar).
        </p>
        <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'new' })}>
          <PlusIcon size={18} /> Nuevo usuario
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          {error}
        </p>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <caption className="sr-only">Usuarios del sistema</caption>
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              <th scope="col" className="px-4 py-3">
                Persona
              </th>
              <th scope="col" className="px-4 py-3">
                Rol
              </th>
              <th scope="col" className="px-4 py-3">
                Estado
              </th>
              <th scope="col" className="px-4 py-3">
                Último ingreso
              </th>
              <th scope="col" className="px-4 py-3">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.isPending && (
              <tr>
                <td colSpan={5} className="px-4 py-4">
                  <div className="skeleton h-8 w-full" />
                </td>
              </tr>
            )}
            {users.isError && <LoadErrorRow colSpan={5} what="los usuarios" error={users.error} onRetry={() => void users.refetch()} />}
            {users.data?.map((user) => (
              <tr key={user.id} className={`border-t border-line ${user.isActive ? '' : 'text-muted'}`}>
                <td className="px-4 py-3">
                  <span className="font-semibold text-text">{user.name}</span>
                  {user.id === me.id && <span className="badge ml-2 bg-accent-soft text-accent">Tú</span>}
                  <span className="block font-mono text-xs text-muted">{user.username}</span>
                </td>
                <td className="px-4 py-3">{ROLE_LABELS[user.role]}</td>
                <td className="px-4 py-3">
                  {!user.isActive ? (
                    <span className="badge bg-surface-2 text-muted">Desactivado</span>
                  ) : user.isLocked ? (
                    <span className="badge bg-warn-soft text-warn">Bloqueado</span>
                  ) : (
                    <span className="badge bg-ok-soft text-ok">Activo</span>
                  )}
                </td>
                <td className="px-4 py-3 text-muted">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Nunca'}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1">
                    <button type="button" className="btn btn-ghost !min-h-8 !px-3 text-sm" onClick={() => setDialog({ kind: 'edit', user })}>
                      Editar
                    </button>
                    <button type="button" className="btn btn-ghost !min-h-8 !px-3 text-sm" onClick={() => setDialog({ kind: 'pin', user })}>
                      Restablecer PIN
                    </button>
                    <button type="button" className="btn btn-ghost !min-h-8 !px-3 text-sm" onClick={() => toggle(user)} disabled={update.isPending}>
                      {user.isActive ? 'Desactivar' : 'Reactivar'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">
          Nada se borra: un usuario desactivado conserva su historial (quién hizo cada movimiento).
        </p>
      </div>

      {dialog?.kind === 'new' && <UserDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && <UserDialog user={dialog.user} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'pin' && <ResetPinDialog user={dialog.user} onClose={() => setDialog(null)} />}
    </div>
  );
}
