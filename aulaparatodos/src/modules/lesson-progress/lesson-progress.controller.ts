import {
  Controller,
  Get,
  Patch,
  Param,
  ParseUUIDPipe,
  Req,
  UseGuards,
} from '@nestjs/common';

import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiOkResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
} from '@nestjs/swagger';

import { JwtAuthGuard } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/user.entity';

import type { AuthenticatedRequest } from '../../auth/guards/jwt-auth/jwt-auth.guard';

import { LessonProgressService } from './lesson-progress.service';

import {
  CompleteLessonResponseDto,
  ModuleProgressResponseDto,
  CourseProgressResponseDto,
  AdminCourseProgressResponseDto,
} from './dto/lesson-progress.dto';

// STUDENT: Gestión del progreso personal
@ApiTags('Lesson Progress')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ALUMNO)
@ApiUnauthorizedResponse({
  description: 'Token requerido, inválido o sesión vencida',
})
@Controller()
export class LessonProgressController {
  constructor(
    private readonly lessonProgressService: LessonProgressService,
  ) {}

  // Marcar una clase como completada
  @Patch('lessons/:lessonId/complete')
  @ApiOperation({
    summary: 'Marcar una clase como completada',
    description:
      'Permite al alumno marcar definitivamente una clase como completada. Requiere una inscripción aprobada, acceso aprobado al módulo y acceso premium cuando corresponda. Si la clase ya fue completada, devuelve el registro original sin modificar su fecha de finalización.',
  })
  @ApiParam({
    name: 'lessonId',
    description: 'UUID de la clase educativa',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Clase completada correctamente',
    type: CompleteLessonResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'UUID inválido',
  })
  @ApiForbiddenResponse({
    description:
      'Usuario sin permisos, inscripción no aprobada, módulo bloqueado o contenido premium no habilitado',
  })
  @ApiNotFoundResponse({
    description:
      'Clase inexistente o perteneciente a un curso inactivo',
  })
  async completeLesson(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<CompleteLessonResponseDto> {
    return await this.lessonProgressService.completeLesson(
      lessonId,
      request.user.sub,
    );
  }

  // Consultar el progreso personal de un módulo
  @Get('modules/:moduleId/progress')
  @ApiOperation({
    summary: 'Consultar el progreso de un módulo',
    description:
      'Devuelve las clases del módulo, su estado de finalización y el porcentaje de progreso del alumno autenticado. Las clases bloqueadas quedan excluidas del cálculo.',
  })
  @ApiParam({
    name: 'moduleId',
    description: 'UUID del módulo educativo',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Progreso del módulo obtenido correctamente',
    type: ModuleProgressResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'UUID inválido',
  })
  @ApiForbiddenResponse({
    description:
      'Usuario sin permisos o inscripción no aprobada',
  })
  @ApiNotFoundResponse({
    description:
      'Módulo inexistente o perteneciente a un curso inactivo',
  })
  async getModuleProgress(
    @Param('moduleId', ParseUUIDPipe) moduleId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<ModuleProgressResponseDto> {
    return await this.lessonProgressService.getModuleProgress(
      moduleId,
      request.user.sub,
    );
  }

  // Consultar el progreso personal de un curso
  @Get('courses/:courseId/progress')
  @ApiOperation({
    summary: 'Consultar el progreso general de un curso',
    description:
      'Devuelve el progreso general del alumno y el detalle de cada módulo y clase. El porcentaje se calcula únicamente sobre las clases accesibles. No modifica la aprobación académica ni las calificaciones del curso.',
  })
  @ApiParam({
    name: 'courseId',
    description: 'UUID del curso educativo',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Progreso del curso obtenido correctamente',
    type: CourseProgressResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'UUID inválido',
  })
  @ApiForbiddenResponse({
    description:
      'Usuario sin permisos o inscripción no aprobada',
  })
  @ApiNotFoundResponse({
    description: 'Curso inexistente o inactivo',
  })
  async getCourseProgress(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Req() request: AuthenticatedRequest,
  ): Promise<CourseProgressResponseDto> {
    return await this.lessonProgressService.getCourseProgress(
      courseId,
      request.user.sub,
    );
  }
}

// ADMIN: Consulta del progreso de estudiantes
@ApiTags('Admin - Lesson Progress')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMINISTRADOR)
@ApiUnauthorizedResponse({
  description: 'Token requerido, inválido o sesión vencida',
})
@ApiForbiddenResponse({
  description: 'No tienes permisos de administrador',
})
@Controller('admin')
export class AdminLessonProgressController {
  constructor(
    private readonly lessonProgressService: LessonProgressService,
  ) {}

  // Consultar el progreso de una inscripción
  @Get('course-enrollments/:id/progress')
  @ApiOperation({
    summary: 'Consultar el progreso de un estudiante',
    description:
      'Operación exclusiva para administradores. Permite consultar el progreso de un estudiante mediante el UUID de su inscripción, incluyendo el historial de clases completadas en inscripciones canceladas. Es una operación de solo lectura.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID de la inscripción del estudiante',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Progreso del estudiante obtenido correctamente',
    type: AdminCourseProgressResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'UUID inválido',
  })
  @ApiNotFoundResponse({
    description: 'Inscripción no encontrada',
  })
  async getEnrollmentProgress(
    @Param('id', ParseUUIDPipe) enrollmentId: string,
  ): Promise<AdminCourseProgressResponseDto> {
    return await this.lessonProgressService.getEnrollmentProgressAdmin(
      enrollmentId,
    );
  }
}