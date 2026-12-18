import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import { helmetConfig } from './security/security.config';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });

  // Necesario detrás del proxy inverso de Render para leer la IP real del cliente
  app.set('trust proxy', 1);

  app.enableShutdownHooks();

  app.use(helmet(helmetConfig));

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

  // Cookies de sesión DESACTIVADAS hasta migrar junto con el frontend, que hoy usa
  // localStorage y POST /auth/google. El código está en la rama feat/correcciones:
  // app.use(cookieParser());
  // No reemplazar esta lista por un único origen: incluye producción y previews.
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

  // Mismo emoji que usa el logo del frontend, embebido para no servir archivos.
  // El SVG usa comillas dobles: Swagger encierra la URL entre comillas simples.
  const faviconSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="50" y="52" font-size="85" text-anchor="middle" dominant-baseline="central">🎓</text></svg>';

  SwaggerModule.setup('api', app, document, {
    customfavIcon: `data:image/svg+xml,${encodeURIComponent(faviconSvg)}`,
  });

  await app.listen(process.env.PORT ?? 3000);
}

bootstrap().catch((error: unknown) => {
  console.error('No se pudo iniciar la aplicación:', error);
  process.exitCode = 1;
});