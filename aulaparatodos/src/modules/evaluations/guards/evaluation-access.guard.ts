import {
    Injectable,
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    NotFoundException,
    BadRequestException,
    UnauthorizedException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { AuthenticatedRequest } from '../../../auth/guards/jwt-auth/jwt-auth.guard';
import { UsersService } from '../../../users/users.service';
import { UserRole } from '../../../users/user.entity';
import { CourseEnrollmentsRepository } from '../../../course-enrollments/course-enrollments.repository';
import { EnrollmentStatus } from '../../../course-enrollments/entities/course-enrollment.entity';
import { ModuleAccessStatus } from '../../../course-enrollments/entities/module-access.entity';
import { EvaluationsRepository } from '../evaluations.repository';
import { ModulesService } from '../../modules/modules.service';

@Injectable()
export class EvaluationAccessGuard implements CanActivate {
    constructor(
        private readonly usersService: UsersService,
        private readonly courseEnrollmentsRepository: CourseEnrollmentsRepository,
        private readonly evaluationsRepository: EvaluationsRepository,
        private readonly modulesService: ModulesService,
    ) {}

    async canActivate(
        context: ExecutionContext,
    ): Promise<boolean> {
        const request = context
            .switchToHttp()
            .getRequest<AuthenticatedRequest>();

        const userId = request.user?.sub;

        if (!userId) {
            throw new UnauthorizedException(
                'Usuario no autenticado',
            );
        }

        const user = await this.usersService.findById(userId);

        if (!user) {
            throw new UnauthorizedException(
                'Usuario no encontrado',
            );
        }

        if (user.role === UserRole.ADMINISTRADOR) {
            return true;
        }

        if (user.role !== UserRole.ALUMNO) {
            throw new ForbiddenException(
                'No tenés permisos para acceder a las evaluaciones',
            );
        }

        const evaluationId = request.params.evaluationId;
        const moduleId = request.params.moduleId;

        let resolvedModuleId: string;
        let courseId: string;

        if (typeof evaluationId === 'string') {
            if (!isUUID(evaluationId)) {
                throw new BadRequestException(
                    'El ID de la evaluación no es válido',
                );
            }

            const evaluation =
                await this.evaluationsRepository.findOne(
                    evaluationId,
                );

            if (
                !evaluation ||
                !evaluation.activo ||
                !evaluation.modulo.curso.activo
            ) {
                throw new NotFoundException(
                    'Evaluación no encontrada',
                );
            }

            resolvedModuleId = evaluation.moduloId;
            courseId = evaluation.modulo.cursoId;
        } else if (typeof moduleId === 'string') {
            if (!isUUID(moduleId)) {
                throw new BadRequestException(
                    'El ID del módulo no es válido',
                );
            }

            const modulo =
                await this.modulesService.findOne(moduleId);

            resolvedModuleId = modulo.id;
            courseId = modulo.cursoId;
        } else {
            throw new BadRequestException(
                'No se pudo identificar el módulo de la evaluación',
            );
        }

        const enrollment =
            await this.courseEnrollmentsRepository
                .findEnrollmentByUserAndCourse(
                    userId,
                    courseId,
                );

        if (
            !enrollment ||
            enrollment.status !== EnrollmentStatus.APPROVED
        ) {
            throw new ForbiddenException(
                'Necesitás una inscripción aprobada en el curso',
            );
        }

        const moduleAccess =
            await this.courseEnrollmentsRepository
                .findModuleAccessByUserAndModule(
                    userId,
                    resolvedModuleId,
                );

        if (
            !moduleAccess ||
            moduleAccess.status !== ModuleAccessStatus.APPROVED ||
            moduleAccess.enrollmentId !== enrollment.id
        ) {
            throw new ForbiddenException(
                'No tenés acceso aprobado a este módulo',
            );
        }

        return true;
    }
}