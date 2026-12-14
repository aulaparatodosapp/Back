import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { LessonProgress } from './entities/lesson-progress.entity';

import {
  LessonProgressController,
  AdminLessonProgressController,
} from './lesson-progress.controller';

import { LessonProgressService } from './lesson-progress.service';
import { LessonProgressRepository } from './lesson-progress.repository';

import { AuthModule } from '../../auth/auth.module';
import { PremiumAccessModule } from '../../donations/premium-access.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([LessonProgress]),
    AuthModule,
    PremiumAccessModule,
  ],
  controllers: [
    LessonProgressController,
    AdminLessonProgressController,
  ],
  providers: [
    LessonProgressService,
    LessonProgressRepository,
  ],
  exports: [
    LessonProgressService,
  ],
})
export class LessonProgressModule {}