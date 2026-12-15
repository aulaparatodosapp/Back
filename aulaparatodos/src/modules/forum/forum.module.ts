import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../../auth/auth.module';
import { CourseEnrollment } from '../../course-enrollments/entities/course-enrollment.entity';
import { NotificationsEmailModule } from '../../notifications-email/notifications-email.module';
import { User } from '../../users/user.entity';
import { Course } from '../courses/entities/course.entity';
import { Lesson } from '../lessons/entities/lesson.entity';
import { ForumReply } from './entities/forum-reply.entity';
import { ForumThread } from './entities/forum-thread.entity';
import { AdminForumController, ForumController } from './forum.controller';
import { ForumService } from './forum.service';

@Module({
  imports: [
    AuthModule,
    NotificationsEmailModule,
    TypeOrmModule.forFeature([
      ForumThread,
      ForumReply,
      CourseEnrollment,
      Course,
      Lesson,
      User,
    ]),
  ],
  controllers: [ForumController, AdminForumController],
  providers: [ForumService],
  exports: [ForumService],
})
export class ForumModule {}
