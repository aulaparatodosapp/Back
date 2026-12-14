import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Get,
  Patch,
  Delete,
  UseGuards,
} from '@nestjs/common';

import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiNotFoundResponse,
  ApiBadRequestResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { JwtAuthGuard } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/user.entity';
import { ModuleAccessGuard } from '../../course-enrollments/guards/module-access.guard';
import { ModuleAccessParam } from '../../course-enrollments/decorators/module-access-param.decorator';
import type { AuthenticatedRequest } from '../../auth/guards/jwt-auth/jwt-auth.guard';

import { LessonsService } from './lessons.service';

import {
  CreateLessonDto,
  UpdateLessonDto,
  PublicLessonDto,
} from './dto/lessons.dto';

const publicLessonExample = {
  id: '0967f3e7-04d8-4b39-b335-41c733bc2262',
  moduloId: 'd91d3755-c929-4863-be37-51a519e52a24',
  titulo: 'Ejercicios prácticos con variables',
  descripcion: 'Ejercicios para aplicar los conocimientos adquiridos.',
  esPremium: true,
  orden: 1,
};

const adminLessonExample = {
  ...publicLessonExample,
  contenido: 'Resolución de ejercicios prácticos.',
  videoUrl: 'https://www.youtube.com/watch?v=ejemplo',
};

@ApiTags('Lessons')
@Controller()
export class LessonsController {
  constructor(
    private readonly lessonsService: LessonsService,
  ) {}

  // ADMIN: Crear clase
  @Post('modules/:moduleId/lessons')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Crear una clase dentro de un módulo',
    description:
      'Operación exclusiva para usuarios administradores. Permite crear clases estándar o Premium. La nueva clase debe ocupar la siguiente posición disponible dentro del módulo.',
  })
  @ApiParam({
    name: 'moduleId',
    description: 'UUID del módulo educativo',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiBody({ type: CreateLessonDto })
  @ApiCreatedResponse({
    description: 'Clase creada correctamente',
    schema: {
      example: adminLessonExample,
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Token requerido, inválido o sesión vencida',
  })
  @ApiForbiddenResponse({
    description: 'No tienes permisos de administrador',
  })
  @ApiNotFoundResponse({
    description: 'Módulo no encontrado',
  })
  @ApiBadRequestResponse({
    description:
      'UUID inválido, datos incorrectos o posición no consecutiva.',
  })
  async create(
    @Param('moduleId', ParseUUIDPipe) moduleId: string,
    @Body() createLessonDto: CreateLessonDto,
  ) {
    return await this.lessonsService.create(
      moduleId,
      createLessonDto,
    );
  }

  // Listado público del temario
  @Get('modules/:moduleId/lessons/preview')
  @ApiOperation({
    summary: 'Consultar los títulos públicos de las clases',
    description:
      'No requiere autenticación ni inscripción. Solo devuelve los campos públicos de las clases de un módulo de un curso activo, sin descripción, contenido ni URL de video.',
  })
  @ApiParam({
    name: 'moduleId',
    description: 'UUID del módulo educativo',
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiOkResponse({
    description: 'Temario público ordenado correctamente',
    type: PublicLessonDto,
    isArray: true,
  })
  @ApiNotFoundResponse({
    description: 'Módulo no encontrado o curso inactivo',
  })
  @ApiBadRequestResponse({
    description: 'UUID del módulo inválido',
  })
  async findPublicByModule(
    @Param('moduleId', ParseUUIDPipe) moduleId: string,
  ): Promise<PublicLessonDto[]> {
    return await this.lessonsService.findPublicByModule(moduleId);
  }

  // Listado protegido para alumnos
  @Get('modules/:moduleId/lessons')
  @UseGuards(JwtAuthGuard, ModuleAccessGuard)
  @ModuleAccessParam({ paramName: 'moduleId', type: 'module' })
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Listar las clases de un módulo (requiere acceso aprobado)',
    description:
      'Requiere autenticación y acceso habilitado al módulo. Las clases premium sin donación llegan con bloqueada: true y sin contenido ni videoUrl.',
  })
  @ApiUnauthorizedResponse({
    description: 'Token requerido o inválido',
  })
  @ApiForbiddenResponse({
    description: 'El estudiante no tiene acceso habilitado a este módulo',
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
    description: 'Listado de clases ordenadas correctamente',
    schema: {
      example: [publicLessonExample],
    },
  })
  @ApiNotFoundResponse({
    description: 'Módulo no encontrado o curso inactivo',
  })
  @ApiBadRequestResponse({
    description: 'UUID del módulo inválido',
  })
  async findByModule(
    @Param('moduleId', ParseUUIDPipe) moduleId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.lessonsService.findByModule(moduleId, req.user.sub);
  }

  // Detalle protegido para alumnos
  @Get('lessons/:id')
  @UseGuards(JwtAuthGuard, ModuleAccessGuard)
  @ModuleAccessParam({ paramName: 'id', type: 'lesson' })
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Consultar una clase (requiere acceso aprobado al módulo)',
    description:
      'Requiere autenticación y acceso habilitado al módulo. Las clases premium además requieren una donación exitosa (403).',
  })
  @ApiUnauthorizedResponse({
    description: 'Token requerido o inválido',
  })
  @ApiForbiddenResponse({
    description: 'El estudiante no tiene acceso habilitado al módulo de esta clase',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID de la clase',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Clase encontrada correctamente',
    schema: {
      example: publicLessonExample,
    },
  })
  @ApiNotFoundResponse({
    description: 'Clase no encontrada o curso inactivo',
  })
  @ApiBadRequestResponse({
    description: 'UUID de la clase inválido',
  })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.lessonsService.findOne(id, req.user.sub);
  }

  // ADMIN: Actualizar clase
  @Patch('lessons/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Actualizar una clase',
    description:
      'Operación exclusiva para usuarios administradores. Permite actualizar el título, descripción, contenido, video, clasificación Premium y posición de una clase. Si se modifica el orden, las demás clases se reorganizan automáticamente.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID de la clase',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiBody({ type: UpdateLessonDto })
  @ApiOkResponse({
    description: 'Clase actualizada correctamente',
    schema: {
      example: adminLessonExample,
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Token requerido, inválido o sesión vencida',
  })
  @ApiForbiddenResponse({
    description: 'No tienes permisos de administrador',
  })
  @ApiNotFoundResponse({
    description: 'Clase no encontrada',
  })
  @ApiBadRequestResponse({
    description:
      'UUID inválido, datos incorrectos o posición fuera del rango permitido.',
  })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateLessonDto: UpdateLessonDto,
  ) {
    return await this.lessonsService.update(
      id,
      updateLessonDto,
    );
  }

  // ADMIN: Eliminar clase
  @Delete('lessons/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Eliminar una clase',
    description:
      'Operación exclusiva para usuarios administradores. Elimina una clase y reorganiza automáticamente las posiciones de las clases restantes dentro del módulo.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID de la clase',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Clase eliminada correctamente',
    schema: {
      example: {
        id: publicLessonExample.id,
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Token requerido, inválido o sesión vencida',
  })
  @ApiForbiddenResponse({
    description: 'No tienes permisos de administrador',
  })
  @ApiNotFoundResponse({
    description: 'Clase no encontrada',
  })
  @ApiBadRequestResponse({
    description: 'UUID de la clase inválido',
  })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return await this.lessonsService.remove(id);
  }
}

@ApiTags('Admin - Lessons')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
  description: 'Token requerido, inválido o sesión vencida',
})
@ApiForbiddenResponse({
  description: 'No tienes permisos de administrador',
})
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMINISTRADOR)
@Controller('admin')
export class AdminLessonsController {
  constructor(
    private readonly lessonsService: LessonsService,
  ) {}

  // ADMIN: Listar todas las clases de un módulo
  @Get('modules/:moduleId/lessons')
  @ApiOperation({
    summary: 'Obtener todas las clases de un módulo',
    description:
      'Operación exclusiva para usuarios administradores. Permite consultar las clases de un módulo perteneciente a un curso activo o inactivo, incluyendo contenido educativo y URL del video.',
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
    description: 'Listado de clases obtenido correctamente',
    schema: {
      example: [adminLessonExample],
    },
  })
  @ApiNotFoundResponse({
    description: 'Módulo no encontrado',
  })
  @ApiBadRequestResponse({
    description: 'UUID del módulo inválido',
  })
  async findByModuleAdmin(
    @Param('moduleId', ParseUUIDPipe) moduleId: string,
  ) {
    return await this.lessonsService.findByModuleAdmin(
      moduleId,
    );
  }

  // ADMIN: Consultar cualquier clase
  @Get('lessons/:id')
  @ApiOperation({
    summary: 'Obtener el detalle completo de una clase',
    description:
      'Operación exclusiva para usuarios administradores. Permite consultar una clase independientemente del estado del curso, incluyendo contenido educativo y URL del video.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID de la clase',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Clase encontrada correctamente',
    schema: {
      example: adminLessonExample,
    },
  })
  @ApiNotFoundResponse({
    description: 'Clase no encontrada',
  })
  @ApiBadRequestResponse({
    description: 'UUID de la clase inválido',
  })
  async findOneAdmin(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return await this.lessonsService.findOneAdmin(id);
  }
}


