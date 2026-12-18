import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles/roles.guard';
import { UserRole } from '../users/user.entity';
import { CourseEnrollmentsService } from './course-enrollments.service';
import {
  CreateCourseEnrollmentDto,
  FilterCourseEnrollmentsDto,
  UpdateCourseEnrollmentDto,
  UpdateCourseStatusDto,
  UpdateModuleAccessDto,
} from './dto/course-enrollments.dto';
import {
  WebhookCourseStatusDto,
  WebhookModuleAccessDto,
} from './dto/course-enrollments-webhooks.dto';
import { WebhookSecretGuard } from './guards/webhook-secret.guard';

@ApiTags('Course Enrollments')
@Controller('course-enrollments')
export class CourseEnrollmentsController {
  constructor(
    private readonly courseEnrollmentsService: CourseEnrollmentsService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ALUMNO, UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Inscribirse a un curso (estado inicial pendiente)',
    description:
      'Crea la inscripción del estudiante en estado "pending" y genera solicitudes de acceso en estado "pending" para los módulos del curso (o para un módulo específico si se envía moduleId).',
  })
  @ApiCreatedResponse({
    description: 'Inscripción creada en estado pendiente',
  })
  @ApiBadRequestResponse({
    description: 'Datos inválidos o curso inactivo',
  })
  create(
    @Req() req: AuthenticatedRequest,
    @Body() createCourseEnrollmentDto: CreateCourseEnrollmentDto,
  ) {
    return this.courseEnrollmentsService.create(
      createCourseEnrollmentDto,
      req.user.sub,
    );
  }

  @Get('me')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ALUMNO, UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Listar las inscripciones del usuario autenticado',
    description:
      'Devuelve las inscripciones del usuario actual junto con el estado de acceso de cada módulo y el estado de aprobación del curso.',
  })
  @ApiOkResponse({
    description: 'Listado de inscripciones del usuario',
  })
  findMyEnrollments(
    @Req() req: AuthenticatedRequest,
    @Query() filters: FilterCourseEnrollmentsDto,
  ) {
    return this.courseEnrollmentsService.findMyEnrollments(
      req.user.sub,
      filters,
    );
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Listar todas las inscripciones (Administrador)',
    description:
      'Permite al administrador filtrar inscripciones por curso, usuario, estado de inscripción o estado de aprobación del curso.',
  })
  @ApiOkResponse({
    description: 'Listado paginado de inscripciones',
  })
  findAll(@Query() filters: FilterCourseEnrollmentsDto) {
    return this.courseEnrollmentsService.findAll(filters);
  }

  @SkipThrottle()
  @Post('webhooks/module-access')
  @UseGuards(WebhookSecretGuard)
  @HttpCode(HttpStatus.OK)
  @ApiHeader({
    name: 'x-webhook-secret',
    description: 'Clave secreta configurada en ENROLLMENTS_WEBHOOK_SECRET',
    required: true,
  })
  @ApiOperation({
    summary: 'Webhook de acceso a módulos (estado por defecto: pending)',
    description:
      'Recibe una notificación para crear o actualizar el estado de acceso a módulos en la base de datos. Si no se envía status, se registra por defecto como "pending" para posterior aprobación del administrador.',
  })
  @ApiOkResponse({
    description: 'Webhook procesado y estado de módulo actualizado en BD',
  })
  @ApiUnauthorizedResponse({
    description: 'Header x-webhook-secret faltante o inválido',
  })
  handleModuleAccessWebhook(@Body() dto: WebhookModuleAccessDto) {
    return this.courseEnrollmentsService.handleModuleAccessWebhook(dto);
  }

  @SkipThrottle()
  @Post('webhooks/course-status')
  @UseGuards(WebhookSecretGuard)
  @HttpCode(HttpStatus.OK)
  @ApiHeader({
    name: 'x-webhook-secret',
    description: 'Clave secreta configurada en ENROLLMENTS_WEBHOOK_SECRET',
    required: true,
  })
  @ApiOperation({
    summary: 'Webhook de estado de aprobación del curso (certificado)',
    description:
      'Aplica las mismas reglas académicas que la aprobación administrativa. La nota final se calcula automáticamente y la aprobación es definitiva.',
  })
  @ApiOkResponse({
    description: 'Estado del curso actualizado en BD',
  })
  @ApiUnauthorizedResponse({
    description: 'Header x-webhook-secret faltante o inválido',
  })
  @ApiConflictResponse({ description: 'No cumple los requisitos académicos o el curso ya fue aprobado definitivamente' })
  handleCourseStatusWebhook(@Body() dto: WebhookCourseStatusDto) {
    return this.courseEnrollmentsService.handleCourseStatusWebhook(dto);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ALUMNO, UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', format: 'uuid', description: 'UUID de la inscripción' })
  @ApiOperation({
    summary: 'Obtener detalle de una inscripción',
    description:
      'Disponible para el estudiante dueño de la inscripción o un administrador.',
  })
  @ApiOkResponse({ description: 'Detalle de la inscripción' })
  @ApiForbiddenResponse({ description: 'No tienes acceso a esta inscripción' })
  @ApiNotFoundResponse({ description: 'Inscripción no encontrada' })
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.courseEnrollmentsService.findOne(id, req.user.sub);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', format: 'uuid', description: 'UUID de la inscripción' })
  @ApiOperation({
    summary: 'Actualizar estado general de una inscripción (Administrador)',
  })
  @ApiOkResponse({ description: 'Estado de inscripción actualizado' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateCourseEnrollmentDto: UpdateCourseEnrollmentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.courseEnrollmentsService.updateEnrollmentStatus(
      id,
      updateCourseEnrollmentDto,
      req.user.sub,
    );
  }

  @Patch(':id/cancel')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ALUMNO)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', format: 'uuid', description: 'UUID de la inscripción' })
  @ApiOperation({ summary: 'Cancelar una solicitud de inscripción propia pendiente',
    description: 'Libera el cupo una sola vez. Repetir la cancelación no modifica la fecha ni el cupo.' })
  @ApiOkResponse({ description: 'Inscripción cancelada' })
  @ApiBadRequestResponse({ description: 'UUID inválido' })
  @ApiUnauthorizedResponse({ description: 'Token faltante o inválido' })
  @ApiForbiddenResponse({ description: 'Rol no permitido o inscripción ajena' })
  @ApiNotFoundResponse({ description: 'Inscripción no encontrada' })
  @ApiConflictResponse({ description: 'La inscripción no está pendiente ni cancelada' })
  cancelOwnEnrollment(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.courseEnrollmentsService.cancelOwnEnrollment(id, req.user.sub);
  }

  @Patch(':id/modules/:moduleId/access')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', format: 'uuid', description: 'UUID de la inscripción' })
  @ApiParam({ name: 'moduleId', format: 'uuid', description: 'UUID del módulo' })
  @ApiOperation({
    summary: 'Habilitar o revocar acceso de un estudiante a un módulo (Administrador)',
    description:
      'Modifica en la base de datos el estado de acceso del estudiante a un módulo específico (pending, approved o rejected).',
  })
  @ApiOkResponse({ description: 'Acceso al módulo actualizado correctamente' })
  updateModuleAccess(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('moduleId', ParseUUIDPipe) moduleId: string,
    @Body() dto: UpdateModuleAccessDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.courseEnrollmentsService.updateModuleAccess(
      id,
      moduleId,
      dto,
      req.user.sub,
    );
  }

  @Patch(':id/course-status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', format: 'uuid', description: 'UUID de la inscripción' })
  @ApiOperation({
    summary: 'Actualizar estado de aprobación del curso (Administrador)',
    description:
      'Para aprobar exige todas las evaluaciones publicadas aprobadas. Calcula la nota final automáticamente, habilita el certificado y envía el correo. La aprobación es definitiva.',
  })
  @ApiOkResponse({ description: 'Estado académico del curso actualizado' })
  @ApiConflictResponse({ description: 'No cumple los requisitos académicos o el curso ya fue aprobado definitivamente' })
  updateCourseStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCourseStatusDto,
  ) {
    return this.courseEnrollmentsService.updateCourseStatus(id, dto);
  }

  @Get(':id/certificate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ALUMNO, UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', format: 'uuid', description: 'UUID de la inscripción' })
  @ApiOperation({
    summary: 'Ver datos y disponibilidad del certificado',
    description:
      'Permite al estudiante ver su certificado únicamente si el estado del curso es "approved".',
  })
  @ApiOkResponse({ description: 'Datos del certificado disponible' })
  @ApiForbiddenResponse({
    description: 'El estudiante aún no aprobó el curso o no es dueño de la inscripción',
  })
  getCertificateInfo(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.courseEnrollmentsService.getCertificateInfo(id, req.user.sub);
  }

  @Post(':id/certificate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ALUMNO, UserRole.ADMINISTRADOR)
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiProduces('application/pdf')
  @ApiParam({ name: 'id', format: 'uuid', description: 'UUID de la inscripción' })
  @ApiOperation({
    summary: 'Generar y descargar el certificado en PDF',
    description:
      'Valida que el curso esté en estado "approved", genera el certificado PDF dinámicamente con pdfkit y lo devuelve listo para descargar.',
  })
  @ApiOkResponse({
    description: 'Archivo PDF del certificado generado correctamente',
  })
  @ApiForbiddenResponse({
    description: 'El estudiante aún no aprobó el curso o no es dueño de la inscripción',
  })
  async generateAndDownloadCertificate(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { buffer, filename, certificateCode } =
      await this.courseEnrollmentsService.generateCertificatePdf(
        id,
        req.user.sub,
      );

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Certificate-Code': certificateCode,
    });

    return new StreamableFile(buffer);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMINISTRADOR)
  @ApiBearerAuth()
  @ApiParam({ name: 'id', format: 'uuid', description: 'UUID de la inscripción' })
  @ApiOperation({
    summary: 'Eliminar una inscripción (Administrador)',
    description: 'Solo permite eliminar inscripciones sin intentos de evaluación registrados.',
  })
  @ApiOkResponse({ description: 'Inscripción eliminada correctamente' })
  @ApiConflictResponse({
    description: 'La inscripción contiene intentos de evaluación y no puede eliminarse.',
  })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.courseEnrollmentsService.remove(id);
  }
}


