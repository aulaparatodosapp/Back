import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CourseNotificationsModule } from './notifications-email/course-updates/course-notifications.module';
import {
    ConfigModule,
    ConfigService,
} from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecurityModule } from './security/security.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { CoursesModule } from './modules/courses/courses.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { ModulesModule } from './modules/modules/modules.module';
import { LessonsModule } from './modules/lessons/lessons.module';
import { SeedersModule } from './seeders/seeders.module';
import { DonationsModule } from './donations/donations.module';
import { NotificationsEmailModule } from './notifications-email/notifications-email.module';
import { CourseEnrollmentsModule } from './course-enrollments/course-enrollments.module';
import { EvaluationsModule } from './modules/evaluations/evaluations.module';
import { LessonProgressModule } from './modules/lesson-progress/lesson-progress.module';
import { ForumModule } from './modules/forum/forum.module';
import { ChatModule } from './modules/chat/chat.module';
import { typeOrmConfig } from './config/typeorm.config';

@Module({
    imports: [
        ScheduleModule.forRoot(),
        CourseNotificationsModule,
        ConfigModule.forRoot({
            isGlobal: true,
            envFilePath: [
                '.env.development.local',
                '.env',
            ],
        }),
        SecurityModule,
        TypeOrmModule.forRootAsync({
            imports: [ConfigModule],
            inject: [ConfigService],
            useFactory: (
                configService: ConfigService,
            ) => typeOrmConfig(configService),
        }),
        AuthModule,
        UsersModule,
        CoursesModule,
        CategoriesModule,
        ModulesModule,
        LessonsModule,
        SeedersModule,
        DonationsModule,
        NotificationsEmailModule,
        CourseEnrollmentsModule,
        EvaluationsModule,
        LessonProgressModule,
        ForumModule,
        ChatModule,
    ],
    controllers: [AppController],
    providers: [AppService],
})
export class AppModule {}
