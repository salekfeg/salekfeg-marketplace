import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    // Keeps the exact bytes of each request, which Stripe's webhook signature is checked against.
    rawBody: true,
  });
  configureApp(app);
  await app.listen(process.env.PORT ?? 4000);
}
await bootstrap();
