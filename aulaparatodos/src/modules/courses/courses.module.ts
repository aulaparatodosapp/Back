import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Course } from './entities/course.entity';

import {
  CoursesController,
  AdminCoursesController,
} from './courses.controller';

import { CoursesService } from './courses.service';
import { CoursesRepository } from './courses.repository';
import { CategoriesModule } from '../categories/categories.module';
import { AuthModule } from '../../auth/auth.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Course]),
    CategoriesModule,
    AuthModule,
  ],
  controllers: [
    CoursesController,
    AdminCoursesController,
  ],
  providers: [
    CoursesService,
    CoursesRepository,
  ],
  exports: [CoursesService],
})
export class CoursesModule {}
