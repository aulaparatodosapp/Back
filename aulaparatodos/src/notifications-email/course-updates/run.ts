import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { config } from 'dotenv';
import { DataSource } from 'typeorm';
import { typeOrmConfig } from '../../config/typeorm.config';
import { NotificationsEmailService } from '../notifications-email.service';
import { CourseNotificationCheckpoint } from './entities/course-notification-checkpoint.entity';
import { CourseNotificationDelivery } from './entities/course-notification-delivery.entity';
import { CourseNotificationsRepository } from './course-notifications.repository';
import { CourseNotificationsService } from './course-notifications.service';

async function run(): Promise<void> {
  config({ path: ['.env.development.local', '.env'], quiet: true });
  const settings = new ConfigService();
  if (settings.get<string>('COURSE_NOTIFICATIONS_ENABLED') !== 'true') {
    throw new Error(
      'Habilitá COURSE_NOTIFICATIONS_ENABLED=true para ejecutar los avisos.',
    );
  }
  const options = typeOrmConfig(settings);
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
    const remindersOnly = new Date().getUTCMinutes() % 5 !== 0;
    await new CourseNotificationsService(
      settings,
      new CourseNotificationsRepository(dataSource),
      new NotificationsEmailService(settings),
    ).runOnce(remindersOnly);
  } finally {
    if (dataSource.isInitialized) await dataSource.destroy();
  }
}

run().catch((error: unknown) => {
  console.error(
    'No se pudieron procesar las novedades:',
    error instanceof Error ? error.message : 'Error desconocido',
  );
  process.exitCode = 1;
});
