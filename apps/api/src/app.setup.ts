import type { NestExpressApplication } from '@nestjs/platform-express';
import { MAX_IMPORT_BYTES } from '@maxi/shared';
import compression from 'compression';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { requestContextMiddleware } from './auth/request-context';
import { UnexpectedErrorFilter } from './common/unexpected-error.filter';

interface SetupOptions {
  corsOrigins: string[];
  /** Folder with the compiled web app; null = the API does not serve the web (development, tests). */
  webDist: string | null;
}

/** Everything the running app needs besides its modules (shared by main.ts and the integration tests). */
export function configureApp(app: NestExpressApplication, { corsOrigins, webDist }: SetupOptions): void {
  app.setGlobalPrefix('api');
  // Unexpected errors: one safe line in the log (route, person, what failed) and a generic 500 to the client.
  app.useGlobalFilters(new UnexpectedErrorFilter(app.getHttpAdapter()));
  // Smaller transfers over the LAN / VPN (the web app is one big script and the lists are long JSON).
  app.use(compression());
  // What the API returns is private (prices, sales, cash): the browser must not keep it in its cache (shared computers).
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(requestContextMiddleware);
  app.use(
    helmet({
      // The app runs over plain HTTP inside a trusted network (LAN / VPN): do not force https and do not pin it with HSTS.
      hsts: false,
      // These two only work over https / localhost; on a plain-HTTP LAN the browser ignores them and logs a warning.
      crossOriginOpenerPolicy: false,
      originAgentCluster: false,
      contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } },
    }),
  );
  app.enableCors({ origin: corsOrigins, credentials: true });
  app.useBodyParser('json', { limit: '1mb' });
  // Excel uploads travel as the raw body (imports module); same size limit as the file validation.
  app.useBodyParser('raw', { limit: MAX_IMPORT_BYTES, type: 'application/octet-stream' });

  // Production: one port serves both the API (/api) and the compiled web app (hash router: everything lives at "/").
  if (webDist) {
    app.useStaticAssets(webDist, {
      // Files in /assets have a hash in their name: they can be cached; index.html must always be re-checked.
      maxAge: '1y',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html') || filePath.endsWith('theme-init.js')) res.setHeader('Cache-Control', 'no-cache');
      },
    });
  }
}
