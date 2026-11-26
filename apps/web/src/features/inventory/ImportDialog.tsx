import { useRef, useState, type DragEvent } from 'react';
import { MAX_IMPORT_BYTES } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { DownloadIcon, UploadIcon } from '../../components/Icons';
import { useToast } from '../../components/Toast';
import { api, downloadBlob } from '../../lib/api';
import { formatInt } from '../../lib/format';
import { useConfirmImport, usePreviewImport } from '../../lib/queries';
import type { ImportIssue } from '../../lib/types';

const ACCEPTED = /\.(xlsx|xlsm)$/i;

function Stat({ label, value, tone }: { label: string; value: number; tone: 'ok' | 'accent' | 'danger' }) {
  const color = { ok: 'text-ok bg-ok-soft', accent: 'text-accent bg-accent-soft', danger: 'text-danger bg-danger-soft' }[tone];
  return (
    <div className={`rounded-xl px-4 py-3 ${color}`}>
      <p className="tabular text-2xl font-semibold">{formatInt(value)}</p>
      <p className="text-sm">{label}</p>
    </div>
  );
}

function IssueList({ issues, truncated }: { issues: ImportIssue[]; truncated: boolean }) {
  return (
    <div className="max-h-48 overflow-y-auto rounded-xl border border-line">
      <table className="w-full text-left text-sm">
        <thead className="sticky top-0 bg-surface-2 text-xs uppercase text-muted">
          <tr>
            <th className="px-3 py-2">Fila</th>
            <th className="px-3 py-2">Qué corregir</th>
          </tr>
        </thead>
        <tbody>
          {issues.map((i) => (
            <tr key={i.row} className="border-t border-line align-top">
              <td className="tabular px-3 py-2 font-semibold">{i.row}</td>
              <td className="px-3 py-2">{i.messages.join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {truncated && (
        <p className="border-t border-line px-3 py-2 text-xs text-muted">Se muestran los primeros 100. Descarga el Excel de errores para verlos todos.</p>
      )}
    </div>
  );
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [updateStock, setUpdateStock] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const preview = usePreviewImport();
  const confirm = useConfirmImport();

  const result = confirm.data;
  const data = preview.data;

  function choose(selected: File | undefined) {
    if (!selected) return;
    confirm.reset();
    preview.reset();
    if (!ACCEPTED.test(selected.name)) return setFileError('El archivo debe ser de Excel (.xlsx).');
    if (selected.size > MAX_IMPORT_BYTES) return setFileError(`El archivo pesa demasiado (máximo ${MAX_IMPORT_BYTES / 1024 / 1024} MB).`);
    setFileError(null);
    setFile(selected);
    preview.mutate(selected);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files[0]);
  }

  async function downloadErrors() {
    if (!file) return;
    try {
      downloadBlob(await api.postFileForBlob('/imports/errors.xlsx', file), 'errores-importacion.xlsx');
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'No se pudo descargar el reporte.');
    }
  }

  function runImport() {
    if (!file) return;
    confirm.mutate(
      { file, updateStock },
      {
        onSuccess: (r) =>
          r.stopped
            ? toast('error', `La importación se detuvo en la fila ${r.stopped.rowNumber}. Revisa el aviso.`)
            : toast('success', `Importación lista: ${r.createdCount} creados, ${r.updatedCount} actualizados.`),
      },
    );
  }

  const footer = result ? (
    <button type="button" className="btn btn-primary" onClick={onClose}>
      Listo
    </button>
  ) : (
    <>
      <button type="button" className="btn btn-ghost" onClick={onClose}>
        Cancelar
      </button>
      <button type="button" className="btn btn-primary" onClick={runImport} disabled={!data || data.validCount === 0 || confirm.isPending}>
        {confirm.isPending ? 'Importando…' : data ? `Importar ${formatInt(data.validCount)} productos` : 'Importar'}
      </button>
    </>
  );

  return (
    <Dialog title="Importar productos desde Excel" onClose={onClose} footer={footer}>
      {!result && (
        <>
          <ol className="mb-5 space-y-1 text-sm text-muted">
            <li>
              <strong className="text-text">1.</strong> Descarga la plantilla y llénala:{' '}
              <a className="inline-flex items-center gap-1 font-semibold text-accent underline underline-offset-2" href="/api/imports/template.xlsx" download>
                <DownloadIcon size={16} /> plantilla-inventario.xlsx
              </a>
            </li>
            <li>
              <strong className="text-text">2.</strong> Súbela aquí. Te mostramos qué pasaría <em>antes</em> de guardar nada.
            </li>
            <li>
              <strong className="text-text">3.</strong> Si todo se ve bien, confirma.
            </li>
          </ol>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-colors ${dragging ? 'border-accent bg-accent-soft' : 'border-line'}`}
          >
            <span className="text-accent">
              <UploadIcon size={28} />
            </span>
            <p className="text-sm">{file ? <strong>{file.name}</strong> : 'Arrastra tu archivo aquí'}</p>
            <button type="button" className="btn btn-secondary" onClick={() => input.current?.click()} data-autofocus>
              {file ? 'Elegir otro archivo' : 'Elegir archivo de Excel'}
            </button>
            <input
              ref={input}
              type="file"
              accept=".xlsx,.xlsm"
              className="sr-only"
              tabIndex={-1}
              aria-label="Archivo de Excel"
              onChange={(e) => choose(e.target.files?.[0])}
            />
          </div>
          {fileError && (
            <p role="alert" className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {fileError}
            </p>
          )}
          {preview.isPending && <div className="skeleton mt-5 h-24 w-full" aria-label="Revisando el archivo" />}
          {preview.isError && (
            <p role="alert" className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {preview.error.message}
            </p>
          )}

          {data && (
            <div className="mt-5 space-y-4" aria-live="polite">
              {data.legacy && (
                <p className="rounded-lg bg-accent-soft px-3 py-2 text-sm">
                  Leímos tu Excel tal como está: <strong>{data.sheets.length} hojas</strong> (cada una es una categoría), {data.totalRows} filas con datos
                  {data.skippedBlankRows > 0 && ` y ${data.skippedBlankRows} filas vacías ignoradas`}. Los productos quedan sin proveedor: agrégalos con una
                  columna PROVEEDOR si quieres asignarlos.
                </p>
              )}
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">Esto es lo que pasaría</h3>
              <div className="grid grid-cols-3 gap-3">
                <Stat label="Se crearán" value={data.createCount} tone="ok" />
                <Stat label="Se actualizarán" value={data.updateCount} tone="accent" />
                <Stat label="Con errores" value={data.errorCount} tone="danger" />
              </div>
              {(data.newBrands.length > 0 || data.newLocations.length > 0) && (
                <p className="text-sm text-muted">
                  También se crearán:{' '}
                  {[data.newBrands.length > 0 && `${data.newBrands.length} marcas`, data.newLocations.length > 0 && `${data.newLocations.length} ubicaciones`]
                    .filter(Boolean)
                    .join(', ')}
                  .
                </p>
              )}
              {data.ignoredColumns.length > 0 && (
                <p className="text-sm text-muted">Columnas ignoradas (el sistema las calcula): {data.ignoredColumns.join(', ')}.</p>
              )}
              {data.errorCount > 0 && (
                <div className="space-y-2">
                  <p className="text-sm">
                    Las filas con error <strong>no se importarán</strong>. Corrígelas y vuelve a subir el archivo.
                  </p>
                  <IssueList issues={data.errors} truncated={data.errorsTruncated} />
                  <button type="button" className="btn btn-secondary" onClick={() => void downloadErrors()}>
                    <DownloadIcon size={16} /> Descargar Excel de errores
                  </button>
                </div>
              )}
              {data.updateCount > 0 && (
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
                    checked={updateStock}
                    onChange={(e) => setUpdateStock(e.target.checked)}
                  />
                  <span>
                    <strong>Actualizar también el stock</strong> de los {data.updateCount} productos que ya existen.
                    <span className="block text-muted">Si no lo marcas, su stock no cambia (solo se actualizan sus datos y precios).</span>
                  </span>
                </label>
              )}
            </div>
          )}
          {confirm.isError && (
            <p role="alert" className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {confirm.error.message}
            </p>
          )}
        </>
      )}

      {result && (
        <div className="space-y-4" aria-live="polite">
          {result.stopped && (
            <div role="alert" className="space-y-1 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              <p className="font-semibold">La importación se detuvo en la fila {result.stopped.rowNumber}.</p>
              <p>{result.stopped.reason}</p>
              <p>
                Las filas anteriores quedaron guardadas; las siguientes no se procesaron. Vuelve a importar el mismo archivo: lo ya importado se reconoce y no
                se duplica.
              </p>
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Creados" value={result.createdCount} tone="ok" />
            <Stat label="Actualizados" value={result.updatedCount} tone="accent" />
            <Stat label="Con errores" value={result.errorCount} tone="danger" />
          </div>
          {result.stockAdjustedCount > 0 && <p className="text-sm text-muted">Stock ajustado en {result.stockAdjustedCount} productos.</p>}
          {result.errorCount > 0 && (
            <>
              <IssueList issues={result.errors} truncated={result.errorsTruncated} />
              <button type="button" className="btn btn-secondary" onClick={() => void downloadErrors()}>
                <DownloadIcon size={16} /> Descargar Excel de errores
              </button>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
