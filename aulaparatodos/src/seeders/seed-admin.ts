import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { config } from 'dotenv';
import { DataSource } from 'typeorm';
import { typeOrmConfig } from '../config/typeorm.config';
import { User } from '../users/user.entity';
import { seedAdminAccount } from './admin.seed';

async function bootstrap(): Promise<void> {
  config({ quiet: true });
  const settings = new ConfigService();
  const credentials = {
    email: settings.getOrThrow<string>('ADMIN_EMAIL'),
    password: settings.getOrThrow<string>('ADMIN_PASSWORD'),
  };
  const databaseOptions = typeOrmConfig(settings);

  if (databaseOptions.type !== 'postgres') {
    throw new Error('El seed de administrador requiere PostgreSQL');
  }

  const dataSource = new DataSource({
    ...databaseOptions,
    type: 'postgres',
    entities: [User],
    synchronize: false,
    migrationsRun: false,
    logging: false,
  });

  try {
    await dataSource.initialize();
    const admin = await seedAdminAccount(
      dataSource.getRepository(User),
      credentials,
    );
    console.log(
      `Administrador ${admin.created ? 'creado' : 'ya existente'}: ${admin.email} (rol: ${admin.role})`,
    );
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

bootstrap().catch((error: unknown) => {
  console.error(
    'No se pudo crear el administrador:',
    error instanceof Error ? error.message : 'Error desconocido',
  );
  process.exitCode = 1;
});
