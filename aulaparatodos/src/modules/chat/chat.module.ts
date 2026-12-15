import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../../auth/auth.module';
import { CourseEnrollment } from '../../course-enrollments/entities/course-enrollment.entity';
import { Course } from '../courses/entities/course.entity';
import { ForumModule } from '../forum/forum.module';
import { LessonProgressModule } from '../lesson-progress/lesson-progress.module';
import { CourseModule } from '../modules/entities/course-module.entity';
import { ChatToolsService } from './chat-tools.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { GeminiService } from './gemini.service';

@Module({
  imports: [
    AuthModule,
    ForumModule,
    LessonProgressModule,
    TypeOrmModule.forFeature([Course, CourseModule, CourseEnrollment]),
  ],
  controllers: [ChatController],
  providers: [ChatService, ChatToolsService, GeminiService],
})
export class ChatModule {}
