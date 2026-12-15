import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Evaluation } from './entities/evaluation.entity';
import { Question } from './entities/question.entity';
import { QuestionOption } from './entities/question-option.entity';
import { EvaluationAttempt } from './entities/evaluation-attempt.entity';
import { StudentAnswer } from './entities/student-answer.entity';
import { EvaluationsController, AdminEvaluationsController } from './evaluations.controller';
import { AdminQuestionsController } from './questions.controller';
import { AttemptsController } from './attempts.controller';
import { ResultsController } from './results.controller';
import { EvaluationsService } from './evaluations.service';
import { QuestionsService } from './questions.service';
import { AttemptsService } from './attempts.service';
import { AttemptsExpirationService } from './attempts-expiration.service';
import { ResultsService } from './results.service';
import { EvaluationsRepository } from './evaluations.repository';
import { QuestionsRepository } from './questions.repository';
import { AttemptsRepository } from './attempts.repository';
import { ResultsRepository } from './results.repository';
import { EvaluationAccessGuard } from './guards/evaluation-access.guard';
import { ModulesModule } from '../modules/modules.module';
import { AuthModule } from '../../auth/auth.module';
import { CourseEnrollmentsModule } from '../../course-enrollments/course-enrollments.module';
import { LessonProgressModule } from '../lesson-progress/lesson-progress.module';

@Module({
    imports: [TypeOrmModule.forFeature([Evaluation, Question, QuestionOption, EvaluationAttempt, StudentAnswer]), ModulesModule, AuthModule, CourseEnrollmentsModule, LessonProgressModule],
    controllers: [EvaluationsController, AdminEvaluationsController, AdminQuestionsController, AttemptsController, ResultsController],
    providers: [EvaluationsService, EvaluationsRepository, QuestionsService, QuestionsRepository, AttemptsService, AttemptsRepository, AttemptsExpirationService, ResultsService, ResultsRepository, EvaluationAccessGuard],
    exports: [EvaluationsService],
})
export class EvaluationsModule {}
