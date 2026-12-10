import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { Course } from '../modules/courses/entities/course.entity';
import { Lesson } from '../modules/lessons/entities/lesson.entity';
import { CourseModule } from '../modules/modules/entities/course-module.entity';
import { NotificationsEmailModule } from '../notifications-email/notifications-email.module';
import { User } from '../users/user.entity';
import { CertificatePdfService } from './certificate-pdf.service';
import { CourseEnrollmentsController } from './course-enrollments.controller';
import { CourseEnrollmentsRepository } from './course-enrollments.repository';
import { CourseEnrollmentsService } from './course-enrollments.service';
import { CourseEnrollment } from './entities/course-enrollment.entity';
import { ModuleAccess } from './entities/module-access.entity';
import { ModuleAccessGuard } from './guards/module-access.guard';
import { WebhookSecretGuard } from './guards/webhook-secret.guard';

@Module({
  imports: [
    AuthModule,
    NotificationsEmailModule,
    TypeOrmModule.forFeature([
      CourseEnrollment,
      ModuleAccess,
      Course,
      CourseModule,
      Lesson,
      User,
    ]),
  ],
  controllers: [CourseEnrollmentsController],
  providers: [
    CourseEnrollmentsService,
    CourseEnrollmentsRepository,
    CertificatePdfService,
    ModuleAccessGuard,
    WebhookSecretGuard,
  ],
  exports: [
    CourseEnrollmentsService,
    CourseEnrollmentsRepository,
    ModuleAccessGuard,
    TypeOrmModule,
  ],
})
export class CourseEnrollmentsModule {}
