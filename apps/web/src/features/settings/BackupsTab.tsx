import { useEffect, useState } from 'react';
import { LoadErrorRow } from '../../components/LoadError';
import { BACKUP_KIND_LABELS, RESTORE_CONFIRM_WORD, type BackupKind } from '@maxi/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DownloadIcon, PlusIcon } from '../../components/Icons';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api';

interface BackupRow {
  name: string;
  kind: BackupKind;
  size: number;
  createdAt: string;
}

interface BackupList {
  folder: string;
  canRestore: boolean;
  backups: BackupRow[];
  restores: string[];
}

const KIND_STYLE: Record<BackupKind, string> = {
  AUTO: 'bg-surface-2 text-muted',
  MANUAL: 'bg-accent-soft text-accent',
  SAFETY: 'bg-warn-soft text-warn',
};

const when = (iso: string): string =>
  new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date(iso));
const megabytes = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** After a restore the server restarts: wait until it answers again and reload the page (the session may have changed). */
function Restarting() {
  useEffect(() => {
    let down = false;
    const timer = window.setInterval(() => {
      fetch('/api/health')
        .then((res) => {
          if (res.ok && down) window.location.reload();
          if (!res.ok) down = true;
        })
        .catch(() => {
          down = true;
        });
    }, 1500);
    // Safety net: reload anyway after a while.
    const fallback = window.setTimeout(() => window.location.reload(), 45_000);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(fallback);
    };
  }, []);
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-[var(--overlay)] backdrop-blur-sm" role="alertdialog" aria-live="assertive">
      <div className="card max-w-sm space-y-3 p-6 text-center">
        <div className="skeleton mx-auto h-2 w-40" />
        <h2 className="text-lg font-semibold">Restaurando la copia…</h2>
        <p className="text-sm text-muted">La aplicación se está reiniciando. Esta página se recarga sola en unos segundos; luego vuelve a iniciar sesión.</p>
      </div>
    </div>
  );
}

interface IntegrityCheck {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'error';
  detail: string;
}

const CHECK_STYLE: Record<IntegrityCheck['status'], { chip: string; mark: string; text: string }> = {
  ok: { chip: 'bg-ok-soft text-ok', mark: '✓', text: 'Bien' },
  warn: { chip: 'bg-warn-soft text-warn', mark: '!', text: 'Atención' },
  error: { chip: 'bg-danger-soft text-danger', mark: '✕', text: 'Problema' },
};

/** "Revisar la información": the file is healthy, the numbers add up, the protections are on and there are recent backups. */
function IntegrityPanel() {
  const check = useMutation({ mutationFn: () => api.get<{ ranAt: string; checks: IntegrityCheck[] }>('/backups/integrity') });
  const result = check.data;
  const problems = result?.checks.filter((c) => c.status === 'error').length ?? 0;
  const warnings = result?.checks.filter((c) => c.status === 'warn').length ?? 0;
  return (
    <section className="card space-y-3 p-4" aria-labelledby="integrity-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="integrity-title" className="font-semibold">
            Revisión de la información
          </h3>
          <p className="text-sm text-muted">Comprueba, sin cambiar nada, que el archivo esté sano, que los números cuadren y que haya copias recientes.</p>
        </div>
        {/* One button at a time: "Revisar ahora" while hidden, "Ocultar resultado" once the result is showing. */}
        {result ? (
          <button type="button" className="btn btn-secondary" onClick={() => check.reset()}>
            Ocultar resultado
          </button>
        ) : (
          <button type="button" className="btn btn-secondary" onClick={() => check.mutate()} disabled={check.isPending}>
            {check.isPending ? 'Revisando…' : 'Revisar ahora'}
          </button>
        )}
      </div>
      {check.isError && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{check.error.message}</p>}
      {result && (
        <>
          <p
            className={`rounded-lg px-3 py-2 text-sm font-medium ${problems > 0 ? 'bg-danger-soft text-danger' : warnings > 0 ? 'bg-warn-soft text-warn' : 'bg-ok-soft text-ok'}`}
            role="status"
          >
            {problems > 0
              ? `Hay ${problems} problema(s): no hagas cambios y restaura la copia más reciente o pide ayuda.`
              : warnings > 0
                ? `Tu información está bien. Hay ${warnings} recomendación(es) para protegerla mejor.`
                : 'Todo en orden: la información está sana y respaldada.'}
          </p>
          <ul className="divide-y divide-line">
            {result.checks.map((c) => (
              <li key={c.id} className="flex items-start gap-3 py-2 text-sm">
                <span
                  className={`grid h-7 w-7 shrink-0 place-items-center rounded-full font-bold ${CHECK_STYLE[c.status].chip}`}
                  aria-label={CHECK_STYLE[c.status].text}
                >
                  {CHECK_STYLE[c.status].mark}
                </span>
                <span>
                  <span className="block font-semibold">{c.label}</span>
                  <span className="block text-muted">{c.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Configuración › Copias de seguridad: make a copy now, download it (USB / cloud) and restore one, with every warning first. */
export function BackupsTab() {
  const client = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: ['backups'], queryFn: () => api.get<BackupList>('/backups') });
  const create = useMutation({
    mutationFn: () => api.postJson<BackupRow>('/backups', {}),
    onSuccess: () => {
      toast('success', 'Copia creada');
      void client.invalidateQueries({ queryKey: ['backups'] });
    },
  });
  const restore = useMutation({
    mutationFn: (name: string) => api.postJson<{ restarting: boolean }>(`/backups/${encodeURIComponent(name)}/restore`, { confirm: RESTORE_CONFIRM_WORD }),
  });
  const remove = useMutation({
    mutationFn: (name: string) => api.delete<BackupList>(`/backups/${encodeURIComponent(name)}`),
    onSuccess: () => {
      toast('success', 'Copia eliminada');
      setDeleting(null);
      void client.invalidateQueries({ queryKey: ['backups'] });
    },
  });
  const [picked, setPicked] = useState<BackupRow | null>(null);
  const [deleting, setDeleting] = useState<BackupRow | null>(null);
  const [typed, setTyped] = useState('');

  if (restore.isSuccess) return <Restarting />;
  const data = list.data;

  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="max-w-2xl space-y-1 text-sm">
          <p>
            Una copia guarda <strong>toda</strong> la información (inventario, ventas, caja, usuarios). Además de la copia automática diaria, crea una cuando
            quieras: antes de un cambio grande, de cargar un Excel o de cerrar el mes.
          </p>
          <p className="text-muted">
            Las copias quedan en <code className="rounded bg-surface-2 px-1">{data?.folder ?? '…'}</code>. Descarga de vez en cuando una y guárdala fuera de
            este computador (USB o nube): si el disco se daña, esa es la que te salva.
          </p>
          <p className="text-muted">
            Guarda también, aparte y en privado, el archivo <code className="rounded bg-surface-2 px-1">.env</code> de la carpeta del sistema: las copias no lo
            incluyen y sin él los PIN no funcionan en otro computador.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => create.mutate()} disabled={create.isPending}>
          <PlusIcon size={18} /> {create.isPending ? 'Creando…' : 'Crear copia ahora'}
        </button>
      </div>
      {create.isError && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{create.error.message}</p>}
      <IntegrityPanel />
      {data && !data.canRestore && (
        <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
          Para poder restaurar desde aquí, el sistema debe estar iniciado con <strong>scripts\start.bat</strong> (así se vuelve a encender solo).
        </p>
      )}

      {data && data.backups.length > 0 && (
        <p className="text-sm text-muted">
          {data.backups.length} copias · ocupan <strong className="tabular text-text">{megabytes(data.backups.reduce((sum, b) => sum + b.size, 0))}</strong> en
          disco. Las automáticas viejas se borran solas; las manuales y las «antes de restaurar» las eliminas tú cuando ya no las necesites.
        </p>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-sm">
          <caption className="sr-only">Copias de seguridad</caption>
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              {['Fecha', 'Tipo', 'Tamaño', ''].map((h) => (
                <th key={h} scope="col" className="px-4 py-3 font-semibold">
                  {h || <span className="sr-only">Acciones</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.isPending && (
              <tr>
                <td colSpan={4} className="px-4 py-3">
                  <div className="skeleton h-10 w-full" />
                </td>
              </tr>
            )}
            {list.isError && <LoadErrorRow colSpan={4} what="las copias" error={list.error} onRetry={() => void list.refetch()} />}
            {data?.backups.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted">
                  Aún no hay copias. Crea la primera con «Crear copia ahora».
                </td>
              </tr>
            )}
            {data?.backups.map((b, index) => (
              <tr key={b.name} className="border-t border-line">
                <td className="px-4 py-3">
                  <span className="font-semibold">{when(b.createdAt)}</span>
                  {index === 0 && <span className="badge ml-2 bg-ok-soft text-ok">La más reciente</span>}
                  <span className="block font-mono text-xs text-muted">{b.name}</span>
                </td>
                <td className="px-4 py-3">
                  <span className={`badge ${KIND_STYLE[b.kind]}`}>{BACKUP_KIND_LABELS[b.kind]}</span>
                </td>
                <td className="tabular px-4 py-3">{megabytes(b.size)}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    <a className="btn btn-secondary !min-h-9 text-sm" href={`/api/backups/${encodeURIComponent(b.name)}/download`} download>
                      <DownloadIcon size={16} /> Descargar
                    </a>
                    <button
                      type="button"
                      className="btn btn-ghost !min-h-9 text-sm text-danger"
                      disabled={!data.canRestore}
                      onClick={() => {
                        setTyped('');
                        restore.reset();
                        setPicked(b);
                      }}
                    >
                      Restaurar
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost !min-h-9 text-sm text-muted hover:text-danger"
                      disabled={index === 0}
                      title={index === 0 ? 'La más reciente no se elimina: siempre debe quedar una' : 'Eliminar para liberar espacio'}
                      onClick={() => {
                        remove.reset();
                        setDeleting(b);
                      }}
                    >
                      Eliminar
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data && data.restores.length > 0 && (
        <section className="space-y-2 text-sm">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Últimas restauraciones</h3>
          <ul className="space-y-1 text-muted">
            {data.restores.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}

      {deleting && (
        <ConfirmDialog
          title="¿Eliminar esta copia?"
          confirmLabel="Sí, eliminarla"
          pending={remove.isPending}
          error={remove.isError ? remove.error.message : null}
          onConfirm={() => remove.mutate(deleting.name)}
          onClose={() => setDeleting(null)}
        >
          <p>
            Se borra del disco la copia del <strong>{when(deleting.createdAt)}</strong> ({megabytes(deleting.size)}). Ya no podrás volver a esa fecha con ella.
          </p>
          <p className="text-muted">Si quieres conservarla, descárgala antes a una USB o a la nube.</p>
        </ConfirmDialog>
      )}

      {picked && (
        <ConfirmDialog
          title="¿Restaurar esta copia?"
          confirmLabel="Sí, restaurar y reiniciar"
          pending={restore.isPending}
          disabled={typed.trim().toUpperCase() !== RESTORE_CONFIRM_WORD}
          error={restore.isError ? restore.error.message : null}
          onConfirm={() => restore.mutate(picked.name)}
          onClose={() => setPicked(null)}
        >
          <p>
            Vas a volver la información a como estaba el <strong>{when(picked.createdAt)}</strong>.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong>Se pierde todo lo registrado después de esa fecha</strong> (ventas, movimientos, pagos, cierres, cambios de precios…).
            </li>
            <li>Antes de restaurar se guarda automáticamente una copia de cómo está todo ahora, por si te arrepientes.</li>
            <li>La aplicación se reinicia (unos segundos) y todas las personas deben volver a iniciar sesión. Avísales antes.</li>
            <li>
              Los usuarios vuelven a como estaban en esa fecha: si después desactivaste a alguien o le cambiaste el PIN, revísalo en{' '}
              <strong>Configuración › Usuarios</strong>.
            </li>
          </ul>
          <label htmlFor="restore-word" className="block font-semibold">
            Para confirmar escribe {RESTORE_CONFIRM_WORD}
          </label>
          <input id="restore-word" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" data-autofocus />
        </ConfirmDialog>
      )}
    </div>
  );
}
