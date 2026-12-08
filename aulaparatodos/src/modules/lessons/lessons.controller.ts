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
import { ModuleAccessGuard } from '../../course-enrollments/guards/module-access.guard';
import { ModuleAccessParam } from '../../course-enrollments/decorators/module-access-param.decorator';

import { LessonsService } from './lessons.service';

import {
  CreateLessonDto,
  UpdateLessonDto,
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

  @Post('modules/:moduleId/lessons')
  @ApiOperation({
    summary: 'Crear una clase dentro de un módulo',
    description:
      'Operación administrativa. Permite crear clases estándar o Premium. La nueva clase debe ocupar la siguiente posición disponible dentro del módulo.',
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

  @Get('modules/:moduleId/lessons')
  @UseGuards(JwtAuthGuard, ModuleAccessGuard)
  @ModuleAccessParam({ paramName: 'moduleId', type: 'module' })
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Listar las clases de un módulo (requiere acceso aprobado)',
    description:
      'Requiere autenticación y acceso habilitado al módulo por un administrador.',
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
  ) {
    return await this.lessonsService.findByModule(moduleId);
  }

  @Get('lessons/:id')
  @UseGuards(JwtAuthGuard, ModuleAccessGuard)
  @ModuleAccessParam({ paramName: 'id', type: 'lesson' })
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Consultar una clase (requiere acceso aprobado al módulo)',
    description:
      'Requiere autenticación y acceso habilitado al módulo al que pertenece la clase.',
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
  ) {
    return await this.lessonsService.findOne(id);
  }

  @Patch('lessons/:id')
  @ApiOperation({
    summary: 'Actualizar una clase',
    description:
      'Operación administrativa. Permite actualizar el título, descripción, contenido, video, clasificación Premium y posición de una clase. Si se modifica el orden, las demás clases se reorganizan automáticamente.',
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

  @Delete('lessons/:id')
  @ApiOperation({
    summary: 'Eliminar una clase',
    description:
      'Operación administrativa. Elimina una clase y reorganiza automáticamente las posiciones de las clases restantes dentro del módulo.',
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
