import { activityHeaders } from './activity';

/** Error with a message already written for the user (Spanish). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Fired when the API says \"sign in\" on a screen that was working (see AuthProvider). */
export const UNAUTHORIZED_EVENT = 'maxi:unauthorized';

interface ErrorBody {
  message?: unknown;
  errors?: Array<{ field?: string; message?: string }>;
}

async function toApiError(res: Response): Promise<ApiError> {
  let body: ErrorBody = {};
  try {
    body = (await res.json()) as ErrorBody;
  } catch {
    /* not JSON */
  }
  const details = body.errors
    ?.map((e) => e.message)
    .filter(Boolean)
    .join('. ');
  const message = details || (typeof body.message === 'string' ? body.message : '') || 'No se pudo completar la operación. Intenta de nuevo.';
  return new ApiError(message, res.status);
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    // Si la persona usó la app hace poco, se avisa para renovar la sesión (las actualizaciones automáticas no la renuevan).
    res = await fetch(`/api${path}`, { ...init, headers: { ...activityHeaders(), ...(init?.headers as Record<string, string> | undefined) } });
  } catch {
    throw new ApiError('No hay conexión con el servidor. Revisa que la API esté encendida.', 0);
  }
  // The session ended (expired, closed from another place, or the person was deactivated): the app goes back to the sign-in screen.
  if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  if (!res.ok) throw await toApiError(res);
  return res;
}

export const api = {
  async get<T>(path: string): Promise<T> {
    return (await send(path)).json() as Promise<T>;
  },

  async postJson<T>(path: string, body: unknown): Promise<T> {
    const res = await send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.json() as Promise<T>;
  },

  async patchJson<T>(path: string, body: unknown): Promise<T> {
    const res = await send(path, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.json() as Promise<T>;
  },

  async delete<T>(path: string): Promise<T> {
    return (await send(path, { method: 'DELETE' })).json() as Promise<T>;
  },

  /** Uploads an Excel file as the raw request body (what the import endpoints expect). */
  async postFile<T>(path: string, file: File): Promise<T> {
    const res = await send(path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
    return res.json() as Promise<T>;
  },

  async postFileForBlob(path: string, file: File): Promise<Blob> {
    const res = await send(path, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
    return res.blob();
  },
};

/** Saves a Blob as a file download. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // Se libera un momento después: liberarlo enseguida puede cortar la descarga en Safari (B-28).
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
