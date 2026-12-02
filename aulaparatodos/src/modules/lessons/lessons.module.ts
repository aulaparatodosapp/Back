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

@Module({
  imports: [
    TypeOrmModule.forFeature([Lesson]),
    ModulesModule,
    AuthModule,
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
