import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CourseModule } from './entities/course-module.entity';

import {
  ModulesController,
  AdminModulesController,
} from './modules.controller';

import { ModulesService } from './modules.service';
import { ModulesRepository } from './modules.repository';
import { CoursesModule } from '../courses/courses.module';
import { AuthModule } from '../../auth/auth.module';
import { CourseEnrollmentsModule } from '../../course-enrollments/course-enrollments.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([CourseModule]),
    CoursesModule,
    AuthModule,
    CourseEnrollmentsModule,
  ],
  controllers: [
    ModulesController,
    AdminModulesController,
  ],
  providers: [ModulesService, ModulesRepository],
  exports: [ModulesService],
})
export class ModulesModule {}

