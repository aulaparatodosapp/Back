import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  ParseFilePipe,
  MaxFileSizeValidator,
  FileTypeValidator,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';

import { FileInterceptor } from '@nestjs/platform-express';

import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBody,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiBearerAuth,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiConsumes,
} from '@nestjs/swagger';

import { JwtAuthGuard } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/user.entity';

import { CoursesService } from './courses.service';
import { Course } from './entities/course.entity';

import {
  CreateCourseDto,
  UpdateCourseDto,
  FilterCoursesDto,
  FilterAdminCoursesDto,
  UpdateCourseActiveStatusDto,
} from './dto/courses.dto';

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

@ApiTags('Courses')
@Controller('courses')
export class CoursesController {
  constructor(
    private readonly coursesService: CoursesService,
  ) {}

  // Listado público
  @Get()
  @ApiOperation({
    summary: 'Listar cursos activos',
    description:
      'Permite obtener cursos activos con paginación, filtros por categoría, modalidad y nivel, y búsqueda por título o descripción.',
  })
  @ApiOkResponse({
    description: 'Listado de cursos obtenido correctamente',
  })
  @ApiResponse({
    status: 400,
    description: 'Parámetros de consulta inválidos',
  })
  async findAll(@Query() filters: FilterCoursesDto) {
    return this.coursesService.findAll(filters);
  }

  // Detalle público
  @Get(':id')
  @ApiOperation({
    summary: 'Obtener un curso activo por ID',
    description:
      'Devuelve el detalle de un curso activo junto con su categoría, nivel, imagen, descripción detallada, objetivos y requisitos.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID del curso',
    type: String,
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Curso encontrado correctamente',
    type: Course,
  })
  @ApiResponse({
    status: 400,
    description: 'UUID inválido',
  })
  @ApiResponse({
    status: 404,
    description: 'Curso no encontrado',
  })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Course> {
    return this.coursesService.findOne(id);
  }

  // ADMIN: Crear curso
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Crear un curso',
    description:
      'Operación exclusiva para usuarios administradores. Permite crear un curso inactivo asociado a una categoría existente y asignarle un nivel básico, intermedio o avanzado. La imagen se carga mediante el endpoint administrativo de imágenes.',
  })
  @ApiBody({ type: CreateCourseDto })
  @ApiCreatedResponse({
    description: 'Curso creado correctamente',
    type: Course,
  })
  @ApiUnauthorizedResponse({
    description: 'Token requerido, inválido o sesión vencida',
  })
  @ApiForbiddenResponse({
    description: 'No tienes permisos de administrador',
  })
  @ApiResponse({
    status: 400,
    description: 'Datos del curso inválidos',
  })
  @ApiResponse({
    status: 404,
    description: 'Categoría no encontrada',
  })
  async create(
    @Body() createCourseDto: CreateCourseDto,
  ): Promise<Course> {
    return this.coursesService.create(createCourseDto);
  }

  // ADMIN: Editar curso
  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Actualizar un curso',
    description:
      'Operación exclusiva para usuarios administradores. Permite modificar parcialmente los datos de un curso activo o inactivo, incluyendo su nivel. La imagen se gestiona mediante los endpoints administrativos de imágenes.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID del curso a actualizar',
    type: String,
    format: 'uuid',
  })
  @ApiBody({ type: UpdateCourseDto })
  @ApiOkResponse({
    description: 'Curso actualizado correctamente',
    type: Course,
  })
  @ApiUnauthorizedResponse({
    description: 'Token requerido, inválido o sesión vencida',
  })
  @ApiForbiddenResponse({
    description: 'No tienes permisos de administrador',
  })
  @ApiResponse({
    status: 400,
    description: 'Datos inválidos o UUID incorrecto',
  })
  @ApiResponse({
    status: 404,
    description: 'Curso o categoría no encontrada',
  })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateCourseDto: UpdateCourseDto,
  ): Promise<Course> {
    return this.coursesService.update(id, updateCourseDto);
  }

  // ADMIN: Activar o desactivar curso
  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Activar o desactivar un curso',
    description:
      'Operación exclusiva para usuarios administradores. Permite modificar el estado de un curso sin eliminarlo de la base de datos.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID del curso',
    type: String,
    format: 'uuid',
  })
  @ApiBody({ type: UpdateCourseActiveStatusDto })
  @ApiOkResponse({
    description: 'Estado del curso actualizado correctamente',
    type: Course,
  })
  @ApiUnauthorizedResponse({
    description: 'Token requerido, inválido o sesión vencida',
  })
  @ApiForbiddenResponse({
    description: 'No tienes permisos de administrador',
  })
  @ApiResponse({
    status: 400,
    description: 'Estado inválido o UUID incorrecto',
  })
  @ApiResponse({
    status: 404,
    description: 'Curso no encontrado',
  })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateCourseStatusDto: UpdateCourseActiveStatusDto,
  ): Promise<Course> {
    return this.coursesService.updateStatus(
      id,
      updateCourseStatusDto,
    );
  }
}

@ApiTags('Admin - Courses')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
  description: 'Token requerido, inválido o sesión vencida',
})
@ApiForbiddenResponse({
  description: 'No tienes permisos de administrador',
})
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMINISTRADOR)
@Controller('admin/courses')
export class AdminCoursesController {
  constructor(
    private readonly coursesService: CoursesService,
  ) {}

  // ADMIN: Listar todos los cursos
  @Get()
  @ApiOperation({
    summary: 'Listar todos los cursos',
    description:
      'Operación exclusiva para usuarios administradores. Permite consultar cursos activos e inactivos, con paginación, búsqueda y filtros por categoría, modalidad, nivel y estado.',
  })
  @ApiOkResponse({
    description: 'Listado de cursos obtenido correctamente',
  })
  @ApiResponse({
    status: 400,
    description: 'Parámetros de consulta inválidos',
  })
  async findAllAdmin(
    @Query() filters: FilterAdminCoursesDto,
  ) {
    return this.coursesService.findAllAdmin(filters);
  }

  // ADMIN: Consultar cualquier curso por ID
  @Get(':id')
  @ApiOperation({
    summary: 'Obtener cualquier curso por ID',
    description:
      'Operación exclusiva para usuarios administradores. Permite consultar el detalle de un curso independientemente de su estado.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID del curso',
    type: String,
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Curso encontrado correctamente',
    type: Course,
  })
  @ApiResponse({
    status: 400,
    description: 'UUID inválido',
  })
  @ApiResponse({
    status: 404,
    description: 'Curso no encontrado',
  })
  async findOneAdmin(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Course> {
    return this.coursesService.findOneAdmin(id);
  }

  // ADMIN: Subir o reemplazar imagen de portada
  @Post(':id/image')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: MAX_IMAGE_SIZE,
        files: 1,
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Subir o reemplazar la imagen de un curso',
    description:
      'Permite subir una imagen de portada a Cloudinary. Si el curso ya tiene una imagen, se reemplaza por la nueva. Formatos permitidos: JPG, JPEG, PNG y WEBP. Tamaño máximo: 5 MB.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID del curso',
    type: String,
    format: 'uuid',
  })
  @ApiBody({
    required: true,
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'Imagen de portada del curso',
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'Imagen actualizada correctamente',
    type: Course,
  })
  @ApiResponse({
    status: 400,
    description: 'Archivo ausente, formato inválido o UUID incorrecto',
  })
  @ApiResponse({
    status: 404,
    description: 'Curso no encontrado',
  })
  @ApiResponse({
    status: 409,
    description: 'La imagen fue modificada por otra operación',
  })
  @ApiResponse({
    status: 413,
    description: 'La imagen supera el tamaño máximo permitido',
  })
  @ApiResponse({
    status: 502,
    description: 'Error al subir la imagen a Cloudinary',
  })
  async uploadCourseImage(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({
            maxSize: MAX_IMAGE_SIZE + 1,
          }),
          new FileTypeValidator({
            fileType: /^image\/(jpeg|png|webp)$/,
          }),
        ],
        fileIsRequired: true,
      }),
    )
    file: Express.Multer.File,
  ): Promise<Course> {
    return this.coursesService.uploadCourseImage(id, file);
  }

  // ADMIN: Eliminar imagen de portada
  @Delete(':id/image')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Eliminar la imagen de un curso',
    description:
      'Elimina la referencia de la imagen en PostgreSQL e intenta eliminar el recurso asociado en Cloudinary, sin eliminar el curso.',
  })
  @ApiParam({
    name: 'id',
    description: 'UUID del curso',
    type: String,
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Curso actualizado sin imagen',
    type: Course,
  })
  @ApiResponse({
    status: 400,
    description: 'UUID inválido',
  })
  @ApiResponse({
    status: 404,
    description: 'Curso no encontrado',
  })
  @ApiResponse({
    status: 409,
    description: 'La imagen fue modificada por otra operación',
  })
  async deleteCourseImage(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Course> {
    return this.coursesService.deleteCourseImage(id);
  }
}






