
import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { Evaluation } from './entities/evaluation.entity';
import { EvaluationAttempt } from './entities/evaluation-attempt.entity';
import { StudentAnswer } from './entities/student-answer.entity';

import {
    CourseEnrollment,
    EnrollmentStatus,
} from '../../course-enrollments/entities/course-enrollment.entity';

import {
    ModuleAccess,
    ModuleAccessStatus,
} from '../../course-enrollments/entities/module-access.entity';

import { UserRole } from '../../users/user.entity';

@Injectable()
export class ResultsRepository {
    constructor(
        private readonly dataSource: DataSource,
    ) {}

    async findEligibleEnrollments(
        manager: EntityManager,
        evaluation: Evaluation,
    ): Promise<CourseEnrollment[]> {
        return await manager
            .getRepository(CourseEnrollment)
            .createQueryBuilder('enrollment')
            .innerJoinAndSelect(
                'enrollment.user',
                'student',
            )
            .innerJoin(
                ModuleAccess,
                'access',
                `"access"."enrollmentId" = "enrollment"."id"
                AND "access"."userId" = "enrollment"."userId"
                AND "access"."moduleId" = :moduleId
                AND "access"."status" = :accessStatus`,
                {
                    moduleId: evaluation.moduloId,
                    accessStatus:
                        ModuleAccessStatus.APPROVED,
                },
            )
            .where(
                'enrollment.courseId = :courseId',
                {
                    courseId:
                        evaluation.modulo.cursoId,
                },
            )
            .andWhere(
                'enrollment.status = :enrollmentStatus',
                {
                    enrollmentStatus:
                        EnrollmentStatus.APPROVED,
                },
            )
            .andWhere(
                'student.role = :role',
                {
                    role: UserRole.ALUMNO,
                },
            )
            .orderBy('student.name', 'ASC')
            .addOrderBy('student.lastName', 'ASC')
            .addOrderBy('student.id', 'ASC')
            .getMany();
    }

    async findAttemptsByEvaluation(
        manager: EntityManager,
        evaluationId: string,
    ): Promise<EvaluationAttempt[]> {
        return await manager.find(
            EvaluationAttempt,
            {
                where: {
                    evaluacionId: evaluationId,
                },
                order: {
                    numeroIntento: 'ASC',
                },
            },
        );
    }

    async findEnrollmentByStudent(
        manager: EntityManager,
        courseId: string,
        studentId: string,
    ): Promise<CourseEnrollment | null> {
        return await manager.findOne(
            CourseEnrollment,
            {
                where: {
                    courseId,
                    userId: studentId,
                },
                relations: {
                    user: true,
                },
            },
        );
    }

    async findAttempt(
        attemptId: string,
    ): Promise<EvaluationAttempt | null> {
        return await this.dataSource
            .getRepository(EvaluationAttempt)
            .findOne({
                where: {
                    id: attemptId,
                },
                relations: {
                    inscripcion: {
                        user: true,
                    },
                },
            });
    }

    async findCorrectedAnswers(
        manager: EntityManager,
        attemptId: string,
    ): Promise<StudentAnswer[]> {
        return await manager
            .getRepository(StudentAnswer)
            .createQueryBuilder('answer')
            .addSelect('answer.esCorrecta')
            .addSelect('answer.puntajeObtenido')
            .where(
                'answer.intentoId = :attemptId',
                { attemptId },
            )
            .getMany();
    }
}
