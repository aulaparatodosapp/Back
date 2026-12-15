import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { config } from 'dotenv';
import { DataSource } from 'typeorm';
import { typeOrmConfig } from '../../config/typeorm.config';
import { CourseNotificationCheckpoint } from './entities/course-notification-checkpoint.entity';
import { CourseNotificationDelivery } from './entities/course-notification-delivery.entity';
import { CourseNotificationsRepository } from './course-notifications.repository';

async function setup(): Promise<void> {
  config({ path: ['.env.development.local', '.env'], quiet: true });
  const options = typeOrmConfig(new ConfigService());
  if (options.type !== 'postgres')
    throw new Error('Las notificaciones requieren PostgreSQL.');
  const dataSource = new DataSource({
    ...options,
    type: 'postgres',
    entities: [CourseNotificationCheckpoint, CourseNotificationDelivery],
    synchronize: false,
    migrationsRun: false,
    installExtensions: false,
    logging: false,
  });
  try {
    await dataSource.initialize();
    const repository = new CourseNotificationsRepository(dataSource);
    const result = await repository.runExclusive(async (runner) => {
      for (const table of [
        'courses',
        'course_modules',
        'lessons',
        'evaluations',
        'users',
        'course_enrollments',
        'module_accesses',
        'donations',
        'evaluation_attempts',
      ]) {
        if (!(await runner.hasTable(table))) {
          throw new Error(
            `Falta la tabla ${table}. Prepará primero la base de los módulos existentes.`,
          );
        }
      }
      // Este DataSource administra únicamente las dos tablas de notificaciones.
      await dataSource.synchronize();
      return repository.collectChanges(runner, new Date());
    }, false);
    if (result === null)
      throw new Error(
        'Hay otra revisión en curso. Volvé a ejecutar el comando.',
      );
    console.log(
      'Tablas y punto de partida de notificaciones preparados. No se enviaron correos.',
    );
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

setup().catch((error: unknown) => {
  console.error(
    'No se pudieron preparar las notificaciones:',
    error instanceof Error ? error.message : 'Error desconocido',
  );
  process.exitCode = 1;
});
