import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Lesson } from './entities/lesson.entity';

import {
  LessonsController,
  AdminLessonsController,
} from './lessons.controller';

import { LessonsService } from './lessons.service';
import { LessonsRepository } from './lessons.repository';
import { ModulesModule } from '../modules/modules.module';
import { AuthModule } from '../../auth/auth.module';
import { PremiumAccessModule } from '../../donations/premium-access.module';
import { CourseEnrollmentsModule } from '../../course-enrollments/course-enrollments.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Lesson]),
    ModulesModule,
    AuthModule,
    CourseEnrollmentsModule,
    PremiumAccessModule,
  ],
  controllers: [
    LessonsController,
    AdminLessonsController,
  ],
  providers: [
    LessonsService,
    LessonsRepository,
  ],
  exports: [LessonsService],
})
export class LessonsModule {}
