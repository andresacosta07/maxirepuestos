import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertIcon } from './Icons';

interface State {
  failed: boolean;
}

/**
 * Si una pantalla falla al dibujarse (o no se pudo cargar su archivo), se muestra un aviso en su lugar y el menú sigue funcionando.
 * Antes cualquier error dejaba toda la app en blanco. App.tsx le da una `key` por pantalla: al ir a otra, se vuelve a intentar.
 */
export class ScreenErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Queda en la consola del navegador para diagnosticar (no tiene datos de clientes: es el error del programa).
    console.error('Error al mostrar la pantalla:', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center" role="alert">
        <span className="text-danger">
          <AlertIcon size={28} />
        </span>
        <p className="font-semibold">Esta pantalla no se pudo mostrar</p>
        <p className="max-w-md text-sm text-muted">
          Puede que la aplicación se haya actualizado mientras la tenías abierta. Recarga la página; si vuelve a pasar, avisa al administrador.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Recargar la página
        </button>
      </div>
    );
  }
}
