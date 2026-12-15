import { DataSource, DataSourceOptions } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { config } from 'dotenv';

import { typeOrmConfig } from './typeorm.config';

import { Category } from '../modules/categories/entities/category.entity';
import { Course } from '../modules/courses/entities/course.entity';
import { CourseModule } from '../modules/modules/entities/course-module.entity';
import { Lesson } from '../modules/lessons/entities/lesson.entity';

import { User } from '../users/user.entity';
import { Session } from '../auth/session.entity';

import { CourseEnrollment } from '../course-enrollments/entities/course-enrollment.entity';
import { ModuleAccess } from '../course-enrollments/entities/module-access.entity';

import { Evaluation } from '../modules/evaluations/entities/evaluation.entity';
import { Question } from '../modules/evaluations/entities/question.entity';
import { QuestionOption } from '../modules/evaluations/entities/question-option.entity';
import { EvaluationAttempt } from '../modules/evaluations/entities/evaluation-attempt.entity';
import { StudentAnswer } from '../modules/evaluations/entities/student-answer.entity';

import { LessonProgress } from '../modules/lesson-progress/entities/lesson-progress.entity';
import { CourseNotificationCheckpoint } from '../notifications-email/course-updates/entities/course-notification-checkpoint.entity';
import { CourseNotificationDelivery } from '../notifications-email/course-updates/entities/course-notification-delivery.entity';

import { ForumThread } from '../modules/forum/entities/forum-thread.entity';
import { ForumReply } from '../modules/forum/entities/forum-reply.entity';

config({
    path: ['.env.development.local', '.env'],
});

const configService = new ConfigService();

export default new DataSource({
    ...typeOrmConfig(configService),
    entities: [
        Category,
        Course,
        CourseModule,
        Lesson,
        User,
        Session,
        CourseEnrollment,
        ModuleAccess,
        Evaluation,
        Question,
        QuestionOption,
        EvaluationAttempt,
        StudentAnswer,
        LessonProgress,
        ForumThread,
        ForumReply,
        CourseNotificationCheckpoint,
        CourseNotificationDelivery,
    ],
    migrations: [
        __dirname + '/../migrations/*{.ts,.js}',
    ],
} as DataSourceOptions);
