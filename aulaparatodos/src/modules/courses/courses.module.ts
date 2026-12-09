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
import { CloudinaryModule } from '../cloudinary/cloudinary.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Course]),
    CategoriesModule,
    AuthModule,
    CloudinaryModule,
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
