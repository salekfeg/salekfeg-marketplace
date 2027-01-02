import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';

// All app-wide setup lives here, so the real app and the tests cannot drift apart.
export function configureApp(app: INestApplication): void {
  // Standard security headers on every response.
  app.use(helmet());

  // On the host there is one proxy in front. Without this, every visitor would share one
  // address, and one person's failed sign-ins would lock out everybody.
  if (process.env.NODE_ENV === 'production') {
    (
      app.getHttpAdapter().getInstance() as { set(k: string, v: number): void }
    ).set('trust proxy', 1);
  }

  // Parse incoming cookies before any guard or controller reads them.
  app.use(cookieParser());

  // Only our own website may call this API from a browser, and only it may send cookies.
  app.enableCors({
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
    credentials: true,
  });

  // Reject or strip any input we did not explicitly describe.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Every error leaves the API in one consistent, safe shape.
  app.useGlobalFilters(new AllExceptionsFilter());
}
