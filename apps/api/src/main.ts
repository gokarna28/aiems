import 'reflect-metadata';
import { config as loadDotenv } from 'dotenv';
import path from 'node:path';

loadDotenv({ path: path.resolve(__dirname, '../../../.env') });
loadDotenv();

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { API_ENV } from './common/infrastructure.module';
import type { ApiEnv } from './common/config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const env = app.get<ApiEnv>(API_ENV);

  app.enableCors({
    origin: [env.WEB_URL],
    credentials: true,
  });
  app.enableShutdownHooks();

  await app.listen(env.API_PORT);
  console.log(`AIEM API listening on http://localhost:${env.API_PORT}`);
}

void bootstrap();
