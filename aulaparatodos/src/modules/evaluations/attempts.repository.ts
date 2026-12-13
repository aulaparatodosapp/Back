import {
    Injectable,
    NotFoundException,
    ForbiddenException,
    BadRequestException,
} from '@nestjs/common';
import {
    DataSource,
    EntityManager,
    LessThanOrEqual,
} from 'typeorm';

import { Evaluation } from './entities/evaluation.entity';
import { EvaluationAttempt } from './entities/evaluation-attempt.entity';
import { StudentAnswer } from './entities/student-answer.entity';
import { Question } from './entities/question.entity';
import { QuestionOption } from './entities/question-option.entity';

import { EvaluationAttemptStatus } from './enums/evaluation-attempt-status.enum';

import {
    CourseEnrollment,
    EnrollmentStatus,
} from '../../course-enrollments/entities/course-enrollment.entity';

import {
    ModuleAccess,
    ModuleAccessStatus,
} from '../../course-enrollments/entities/module-access.entity';

import {
    User,
    UserRole,
} from '../../users/user.entity';

import { Course } from '../courses/entities/course.entity';
import { CourseModule } from '../modules/entities/course-module.entity';

@Injectable()
export class AttemptsRepository {
    constructor(
        private readonly dataSource: DataSource,
    ) {}

    async transaction<T>(
        operation: (
            manager: EntityManager,
        ) => Promise<T>,
    ): Promise<T> {
        return await this.dataSource.transaction(
            operation,
        );
    }

    async lockEvaluation(
        manager: EntityManager,
        evaluationId: string,
    ): Promise<Evaluation> {
        const evaluation = await manager.findOne(
            Evaluation,
            {
                where: {
                    id: evaluationId,
                },
                lock: {
                    mode: 'pessimistic_write',
                },
            },
        );

        if (!evaluation) {
            throw new NotFoundException(
                'Evaluación no encontrada',
            );
        }

        return evaluation;
    }

    async validateStudentAccess(
        manager: EntityManager,
        userId: string,
        evaluation: Evaluation,
    ): Promise<CourseEnrollment> {
        const user = await manager.findOne(
            User,
            {
                where: {
                    id: userId,
                },
                lock: {
                    mode: 'pessimistic_read',
                },
            },
        );

        if (
            !user ||
            user.role !== UserRole.ALUMNO
        ) {
            throw new ForbiddenException(
                'Solo los estudiantes pueden rendir evaluaciones',
            );
        }

        if (!evaluation.activo) {
            throw new NotFoundException(
                'Evaluación no encontrada',
            );
        }

        const modulo = await manager.findOne(
            CourseModule,
            {
                where: {
                    id: evaluation.moduloId,
                },
            },
        );

        if (!modulo) {
            throw new NotFoundException(
                'Módulo educativo no encontrado',
            );
        }

        const enrollment = await manager.findOne(
            CourseEnrollment,
            {
                where: {
                    userId,
                    courseId: modulo.cursoId,
                },
                lock: {
                    mode: 'pessimistic_read',
                },
            },
        );

        if (
            !enrollment ||
            enrollment.status !==
                EnrollmentStatus.APPROVED
        ) {
            throw new ForbiddenException(
                'Necesitás una inscripción aprobada en el curso',
            );
        }

        const course = await manager.findOne(
            Course,
            {
                where: {
                    id: modulo.cursoId,
                },
                lock: {
                    mode: 'pessimistic_read',
                },
            },
        );

        if (!course || !course.activo) {
            throw new NotFoundException(
                'Curso no disponible',
            );
        }

        const moduleAccess = await manager.findOne(
            ModuleAccess,
            {
                where: {
                    userId,
                    moduleId: modulo.id,
                    enrollmentId: enrollment.id,
                },
                lock: {
                    mode: 'pessimistic_read',
                },
            },
        );

        if (
            !moduleAccess ||
            moduleAccess.status !==
                ModuleAccessStatus.APPROVED
        ) {
            throw new ForbiddenException(
                'No tenés acceso aprobado a este módulo',
            );
        }

        return enrollment;
    }

    async findByEvaluationAndEnrollment(
        manager: EntityManager,
        evaluationId: string,
        enrollmentId: string,
    ): Promise<EvaluationAttempt[]> {
        return await manager.find(
            EvaluationAttempt,
            {
                where: {
                    evaluacionId: evaluationId,
                    inscripcionId: enrollmentId,
                },
                order: {
                    numeroIntento: 'ASC',
                },
            },
        );
    }

    async findOne(
        attemptId: string,
    ): Promise<EvaluationAttempt | null> {
        return await this.dataSource
            .getRepository(EvaluationAttempt)
            .findOne({
                where: {
                    id: attemptId,
                },
            });
    }

    async lockAttempt(
        manager: EntityManager,
        attemptId: string,
    ): Promise<EvaluationAttempt> {
        const attempt = await manager.findOne(
            EvaluationAttempt,
            {
                where: {
                    id: attemptId,
                },
                lock: {
                    mode: 'pessimistic_write',
                },
            },
        );

        if (!attempt) {
            throw new NotFoundException(
                'Intento de evaluación no encontrado',
            );
        }

        return attempt;
    }

    async validateAttemptOwnership(
        manager: EntityManager,
        attempt: EvaluationAttempt,
        enrollmentId: string,
    ): Promise<void> {
        if (
            attempt.inscripcionId !== enrollmentId
        ) {
            throw new ForbiddenException(
                'No tenés permisos para acceder a este intento',
            );
        }
    }

    async createAttempt(
        manager: EntityManager,
        data: Partial<EvaluationAttempt>,
    ): Promise<EvaluationAttempt> {
        const attempt = manager.create(
            EvaluationAttempt,
            data,
        );

        return await manager.save(
            EvaluationAttempt,
            attempt,
        );
    }

    async saveAttempt(
        manager: EntityManager,
        attempt: EvaluationAttempt,
    ): Promise<EvaluationAttempt> {
        return await manager.save(
            EvaluationAttempt,
            attempt,
        );
    }

    async getQuestions(
        manager: EntityManager,
        evaluationId: string,
        includeCorrectAnswers = false,
    ): Promise<Question[]> {
        const query = manager
            .getRepository(Question)
            .createQueryBuilder('question')
            .leftJoinAndSelect(
                'question.opciones',
                'option',
            )
            .where(
                'question.evaluacionId = :evaluationId',
                {
                    evaluationId,
                },
            )
            .orderBy(
                'question.orden',
                'ASC',
            )
            .addOrderBy(
                'option.orden',
                'ASC',
            );

        if (includeCorrectAnswers) {
            query.addSelect('option.esCorrecta');
        }

        return await query.getMany();
    }

    async getAnswers(
        manager: EntityManager,
        attemptId: string,
    ): Promise<StudentAnswer[]> {
        return await manager.find(
            StudentAnswer,
            {
                where: {
                    intentoId: attemptId,
                },
            },
        );
    }

    async saveAnswer(
        manager: EntityManager,
        attempt: EvaluationAttempt,
        questionId: string,
        optionId: string,
    ): Promise<StudentAnswer> {
        const question = await manager.findOne(
            Question,
            {
                where: {
                    id: questionId,
                    evaluacionId:
                        attempt.evaluacionId,
                },
            },
        );

        if (!question) {
            throw new NotFoundException(
                'La pregunta no pertenece a esta evaluación',
            );
        }

        const option = await manager.findOne(
            QuestionOption,
            {
                where: {
                    id: optionId,
                    preguntaId: questionId,
                },
            },
        );

        if (!option) {
            throw new BadRequestException(
                'La opción seleccionada no pertenece a esta pregunta',
            );
        }

        let answer = await manager.findOne(
            StudentAnswer,
            {
                where: {
                    intentoId: attempt.id,
                    preguntaId: questionId,
                },
            },
        );

        if (answer) {
            answer.opcionId = optionId;
        } else {
            answer = manager.create(
                StudentAnswer,
                {
                    intentoId: attempt.id,
                    preguntaId: questionId,
                    opcionId: optionId,
                    esCorrecta: null,
                    puntajeObtenido: null,
                },
            );
        }

        return await manager.save(
            StudentAnswer,
            answer,
        );
    }

    async removeAnswer(
        manager: EntityManager,
        attemptId: string,
        questionId: string,
    ): Promise<void> {
        await manager.delete(
            StudentAnswer,
            {
                intentoId: attemptId,
                preguntaId: questionId,
            },
        );
    }

    async saveCorrectedAnswers(
        manager: EntityManager,
        answers: StudentAnswer[],
    ): Promise<void> {
        if (answers.length === 0) {
            return;
        }

        await manager.save(
            StudentAnswer,
            answers,
        );
    }

    async findExpiredAttempts(
        now: Date,
        limit = 100,
    ): Promise<EvaluationAttempt[]> {
        return await this.dataSource
            .getRepository(EvaluationAttempt)
            .find({
                where: {
                    estado:
                        EvaluationAttemptStatus.EN_PROGRESO,
                    fechaLimite:
                        LessThanOrEqual(now),
                },
                order: {
                    fechaLimite: 'ASC',
                    id: 'ASC',
                },
                take: limit,
            });
    }

    async countAttempts(
        manager: EntityManager,
        evaluationId: string,
    ): Promise<number> {
        return await manager.count(
            EvaluationAttempt,
            {
                where: {
                    evaluacionId: evaluationId,
                },
            },
        );
    }
}