import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });

  // Orígenes sin barra final: el navegador envía `Origin` de esa forma
  const allowedOrigins: (string | RegExp)[] = [
    'https://front-aula-para-todos.vercel.app',
    // URLs de preview del proyecto en Vercel
    /^https:\/\/front-aula-para-todos-[a-z0-9-]+-aula-para-todos\.vercel\.app$/,
    'http://localhost:3000',
  ];
  const frontendOrigin = process.env.FRONTEND_ORIGIN?.trim().replace(
    /\/+$/,
    '',
  );

  if (frontendOrigin && !allowedOrigins.includes(frontendOrigin)) {
    allowedOrigins.push(frontendOrigin);
  }

  app.enableCors({
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('Aula para Todos API')
    .setDescription('API REST de la plataforma educativa Aula para Todos')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('api', app, document);

  await app.listen(process.env.PORT ?? 3000);
}

bootstrap().catch((error: unknown) => {
  console.error('No se pudo iniciar la aplicación:', error);
  process.exitCode = 1;
});
