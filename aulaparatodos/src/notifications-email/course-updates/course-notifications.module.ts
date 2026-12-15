import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationsEmailModule } from '../notifications-email.module';
import { CourseNotificationCheckpoint } from './entities/course-notification-checkpoint.entity';
import { CourseNotificationDelivery } from './entities/course-notification-delivery.entity';
import { CourseNotificationsRepository } from './course-notifications.repository';
import { CourseNotificationsService } from './course-notifications.service';

@Module({
  imports: [
    NotificationsEmailModule,
    TypeOrmModule.forFeature([
      CourseNotificationCheckpoint,
      CourseNotificationDelivery,
    ]),
  ],
  providers: [CourseNotificationsRepository, CourseNotificationsService],
})
export class CourseNotificationsModule {}
