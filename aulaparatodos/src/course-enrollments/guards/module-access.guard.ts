import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { Repository } from 'typeorm';
import type { AuthenticatedRequest } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import { Lesson } from '../../modules/lessons/entities/lesson.entity';
import { UserRole } from '../../users/user.entity';
import { UsersService } from '../../users/users.service';
import { CourseEnrollmentsRepository } from '../course-enrollments.repository';
import {
  MODULE_ACCESS_PARAM_KEY,
  ModuleAccessParamOptions,
} from '../decorators/module-access-param.decorator';

@Injectable()
export class ModuleAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly usersService: UsersService,
    private readonly enrollmentsRepository: CourseEnrollmentsRepository,
    @InjectRepository(Lesson)
    private readonly lessonsRepository: Repository<Lesson>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (!request.user?.sub) {
      throw new UnauthorizedException('Token requerido');
    }

    const user = await this.usersService.findById(request.user.sub);

    if (!user) {
      throw new UnauthorizedException('Usuario no encontrado');
    }

    if (user.role === UserRole.ADMINISTRADOR) {
      return true;
    }

    const options =
      this.reflector.getAllAndOverride<ModuleAccessParamOptions>(
        MODULE_ACCESS_PARAM_KEY,
        [context.getHandler(), context.getClass()],
      ) ?? { paramName: 'moduleId', type: 'module' as const };

    const rawParam = request.params?.[options.paramName];
    const targetId = Array.isArray(rawParam) ? rawParam[0] : rawParam;

    if (!targetId || !isUUID(targetId)) {
      throw new ForbiddenException(
        'No se pudo verificar el acceso al módulo solicitado',
      );
    }

    let resolvedModuleId = targetId;

    if (options.type === 'lesson') {
      const lesson = await this.lessonsRepository.findOne({
        where: { id: targetId },
        select: { id: true, moduloId: true },
      });

      if (!lesson) {
        throw new NotFoundException('Clase no encontrada');
      }

      resolvedModuleId = lesson.moduloId;
    }

    const hasAccess = await this.enrollmentsRepository.hasApprovedModuleAccess(
      user.id,
      resolvedModuleId,
    );

    if (!hasAccess) {
      throw new ForbiddenException(
        'No tienes acceso habilitado a este módulo. Tu solicitud debe ser aprobada por un administrador.',
      );
    }

    return true;
  }
}
