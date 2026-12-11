import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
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

import { ModulesService } from './modules.service';

import {
  CreateModuleDto,
  UpdateModuleDto,
} from './dto/modules.dto';

const moduleExample = {
  id: '828ef6df-8deb-4018-9430-7ba18488e5fd',
  cursoId: '761dee18-48bf-4f95-b6f3-48890608d686',
  titulo: 'Introducción a JavaScript',
  orden: 1,
};

@ApiTags('Modules')
@Controller()
export class ModulesController {
  constructor(
    private readonly modulesService: ModulesService,
  ) {}

  // ADMIN: Crear módulo
  @Post('courses/:courseId/modules')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Crear un módulo educativo dentro de un curso',
    description:
      'Operación exclusiva para usuarios administradores. El nuevo módulo debe ocupar la siguiente posición disponible dentro del curso.',
  })
  @ApiParam({
    name: 'courseId',
    description: 'UUID del curso',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiBody({ type: CreateModuleDto })
  @ApiCreatedResponse({
    description: 'Módulo educativo creado correctamente',
    schema: {
      example: moduleExample,
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Token requerido, inválido o sesión vencida',
  })
  @ApiForbiddenResponse({
    description: 'No tienes permisos de administrador',
  })
  @ApiNotFoundResponse({
    description: 'Curso no encontrado',
  })
  @ApiBadRequestResponse({
    description:
      'UUID inválido, datos incorrectos o posición no consecutiva.',
  })
  async create(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() createModuleDto: CreateModuleDto,
  ) {
    return await this.modulesService.create(
      courseId,
      createModuleDto,
    );
  }

  // Listado público
  @Get('courses/:courseId/modules')
  @ApiOperation({
    summary: 'Obtener todos los módulos de un curso activo',
    description:
      'Consulta pública. Devuelve los módulos ordenados de forma ascendente según su posición.',
  })
  @ApiParam({
    name: 'courseId',
    description: 'UUID del curso',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Listado de módulos ordenados correctamente',
    schema: {
      example: [moduleExample],
    },
  })
  @ApiNotFoundResponse({
    description: 'Curso no encontrado o inactivo',
  })
  @ApiBadRequestResponse({
    description: 'UUID del curso inválido',
  })
  async findByCourse(
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return await this.modulesService.findByCourse(courseId);
  }

  // Detalle público
  @Get('modules/:id')
  @UseGuards(JwtAuthGuard, ModuleAccessGuard)
  @ModuleAccessParam({ paramName: 'id', type: 'module' })
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Consultar un módulo educativo por su ID (requiere acceso aprobado)',
    description:
      'Requiere autenticación y acceso habilitado al módulo por un administrador (los administradores tienen acceso directo).',
  })
  @ApiUnauthorizedResponse({
    description: 'Token requerido o inválido',
  })
  @ApiForbiddenResponse({
    description: 'El estudiante no tiene acceso habilitado a este módulo',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID del módulo',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Módulo encontrado correctamente',
  })
  @ApiNotFoundResponse({
    description: 'Módulo no encontrado o curso inactivo',
  })
  @ApiBadRequestResponse({
    description: 'UUID del módulo inválido',
  })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return await this.modulesService.findOne(id);
  }

  // ADMIN: Actualizar módulo
  @Patch('modules/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Actualizar un módulo educativo',
    description:
      'Operación exclusiva para usuarios administradores. Permite actualizar el título y la posición del módulo. Si se modifica el orden, los demás módulos se reorganizan automáticamente.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID del módulo',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiBody({ type: UpdateModuleDto })
  @ApiOkResponse({
    description: 'Módulo actualizado correctamente',
    schema: {
      example: moduleExample,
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
      'UUID inválido, datos incorrectos o posición fuera del rango permitido.',
  })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateModuleDto: UpdateModuleDto,
  ) {
    return await this.modulesService.update(
      id,
      updateModuleDto,
    );
  }

  // ADMIN: Eliminar módulo
  @Delete('modules/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Eliminar un módulo educativo sin clases ni evaluaciones',
    description:
      'Operación exclusiva para usuarios administradores. Solo permite eliminar módulos que no contienen clases ni evaluaciones asociadas, independientemente del estado de publicación de estas últimas. Los módulos restantes se reordenan automáticamente.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID del módulo',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Módulo eliminado correctamente',
    schema: {
      example: {
        id: moduleExample.id,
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
    description: 'Módulo no encontrado',
  })
  @ApiBadRequestResponse({
    description:
      'UUID inválido o módulo con clases o evaluaciones asociadas.',
  })
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return await this.modulesService.remove(id);
  }
}

@ApiTags('Admin - Modules')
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
export class AdminModulesController {
  constructor(
    private readonly modulesService: ModulesService,
  ) {}

  // ADMIN: Listar módulos de cualquier curso
  @Get('courses/:courseId/modules')
  @ApiOperation({
    summary: 'Obtener los módulos de cualquier curso',
    description:
      'Operación exclusiva para usuarios administradores. Permite consultar los módulos de un curso activo o inactivo, ordenados de forma ascendente según su posición.',
  })
  @ApiParam({
    name: 'courseId',
    description: 'UUID del curso',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Listado de módulos obtenido correctamente',
    schema: {
      example: [moduleExample],
    },
  })
  @ApiNotFoundResponse({
    description: 'Curso no encontrado',
  })
  @ApiBadRequestResponse({
    description: 'UUID del curso inválido',
  })
  async findByCourseAdmin(
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return await this.modulesService.findByCourseAdmin(
      courseId,
    );
  }

  // ADMIN: Consultar cualquier módulo
  @Get('modules/:id')
  @ApiOperation({
    summary: 'Obtener cualquier módulo educativo por su ID',
    description:
      'Operación exclusiva para usuarios administradores. Permite consultar un módulo independientemente del estado del curso al que pertenece.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID del módulo',
    schema: {
      type: 'string',
      format: 'uuid',
    },
  })
  @ApiOkResponse({
    description: 'Módulo encontrado correctamente',
  })
  @ApiNotFoundResponse({
    description: 'Módulo no encontrado',
  })
  @ApiBadRequestResponse({
    description: 'UUID del módulo inválido',
  })
  async findOneAdmin(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return await this.modulesService.findOneAdmin(id);
  }
}
