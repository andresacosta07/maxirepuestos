import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { getConfig } from './config';

async function bootstrap() {
  const { port, corsOrigins, webDist } = getConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app, { corsOrigins, webDist });

  await app.listen(port, '0.0.0.0');
  console.log(`API lista en http://localhost:${port}/api/health`);
  console.log(webDist ? `Web servida desde ${webDist}: abre http://localhost:${port}` : 'Web NO servida por la API (modo desarrollo: usa el puerto 5173).');
}

void bootstrap();
