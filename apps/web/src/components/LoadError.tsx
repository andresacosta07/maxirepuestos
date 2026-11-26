import { AlertIcon } from './Icons';

interface LoadErrorProps {
  /** Qué no se pudo cargar, en minúsculas («los usuarios», «las copias»…). */
  what: string;
  error: Error;
  onRetry: () => void;
}

/**
 * Aviso cuando una consulta falla (M-16 de AUDITORIA.md): dice qué no cargó, por qué y deja reintentar. Antes varias pantallas
 * mostraban una tabla vacía, «No hay resultados.» o un cuadro cargando para siempre, como si no hubiera datos.
 */
export function LoadError({ what, error, onRetry }: LoadErrorProps) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center" role="alert">
      <span className="text-danger">
        <AlertIcon size={28} />
      </span>
      <p className="font-semibold">No pudimos cargar {what}</p>
      <p className="text-sm text-muted">{error.message}</p>
      <button type="button" className="btn btn-secondary" onClick={onRetry}>
        Reintentar
      </button>
    </div>
  );
}

/** El mismo aviso dentro de una tabla (ocupa una fila completa). */
export function LoadErrorRow({ colSpan, ...props }: LoadErrorProps & { colSpan: number }) {
  return (
    <tr>
      <td colSpan={colSpan}>
        <LoadError {...props} />
      </td>
    </tr>
  );
}
