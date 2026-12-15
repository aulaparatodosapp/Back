import {
    Controller,
    Get,
    Post,
    Patch,
    Delete,
    Body,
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
    ApiBody,
    ApiCreatedResponse,
    ApiOkResponse,
    ApiBadRequestResponse,
    ApiNotFoundResponse,
    ApiUnauthorizedResponse,
    ApiForbiddenResponse,
} from '@nestjs/swagger';
import { EvaluationsService } from './evaluations.service';
import {
    CreateEvaluationDto,
    UpdateEvaluationDto,
} from './dto/evaluations.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/user.entity';
import { EvaluationAccessGuard } from './guards/evaluation-access.guard';
import type { AuthenticatedRequest } from '../../auth/guards/jwt-auth/jwt-auth.guard';

const evaluationExample = {
    id: '828ef6df-8deb-4018-9430-7ba18488e5fd',
    moduloId: '761dee18-48bf-4f95-b6f3-48890608d686',
    titulo: 'Evaluación de JavaScript básico',
    descripcion: 'Seleccionar una respuesta por pregunta.',
    fechaInicio: '2026-12-15T11:00:00.000Z',
    fechaFin: '2026-12-21T02:59:00.000Z',
    duracionMinutos: 60,
    intentosMaximos: 3,
    porcentajeAprobacion: 70,
    activo: false,
    cantidadPreguntas: 0,
    puntajeMaximo: 0,
    createdAt: '2026-12-10T20:00:00.000Z',
    updatedAt: '2026-12-10T20:00:00.000Z',
};

const publishedEvaluationExample = {
    ...evaluationExample,
    activo: true,
    cantidadPreguntas: 5,
    puntajeMaximo: 100,
    updatedAt: '2026-12-11T18:00:00.000Z',
};

@ApiTags('Evaluations')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
    description: 'Usuario no autenticado',
})
@ApiForbiddenResponse({
    description: 'Inscripción o acceso al módulo no aprobado',
})
@UseGuards(JwtAuthGuard, EvaluationAccessGuard)
@Controller()
export class EvaluationsController {
    constructor(
        private readonly evaluationsService: EvaluationsService,
    ) {}

    @Get('modules/:moduleId/evaluations')
    @ApiOperation({
        summary: 'Obtener evaluaciones publicadas de un módulo',
        description:
            'Incluye fechas, duración, intentos permitidos, porcentaje de aprobación, cantidad de preguntas y puntaje máximo. No incluye las preguntas ni sus respuestas.',
    })
    @ApiParam({
        name: 'moduleId',
        description: 'UUID del módulo educativo',
    })
    @ApiOkResponse({
        description: 'Evaluaciones obtenidas correctamente',
        schema: {
            example: [
                publishedEvaluationExample,
            ],
        },
    })
    @ApiNotFoundResponse({
        description: 'Módulo educativo no encontrado',
    })
    async findByModule(
        @Param('moduleId', ParseUUIDPipe)
        moduleId: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return await this.evaluationsService.findByModule(
            moduleId,
            request.user.sub,
        );
    }

    @Get('evaluations/:evaluationId')
    @ApiOperation({
        summary: 'Obtener una evaluación publicada por ID',
        description:
            'Devuelve la información general de la evaluación sin revelar las preguntas ni las respuestas correctas.',
    })
    @ApiParam({
        name: 'evaluationId',
        description: 'UUID de la evaluación',
    })
    @ApiOkResponse({
        description: 'Evaluación obtenida correctamente',
        schema: {
            example: publishedEvaluationExample,
        },
    })
    @ApiNotFoundResponse({
        description: 'Evaluación no encontrada',
    })
    async findOne(
        @Param('evaluationId', ParseUUIDPipe)
        evaluationId: string,
    ) {
        const { modulo, ...evaluation } =
            await this.evaluationsService.findOne(
                evaluationId,
            );

        return evaluation;
    }
}

@ApiTags('Admin - Evaluations')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
    description: 'Usuario no autenticado',
})
@ApiForbiddenResponse({
    description: 'Se requieren permisos de administrador',
})
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMINISTRADOR)
@Controller('admin')
export class AdminEvaluationsController {
    constructor(
        private readonly evaluationsService: EvaluationsService,
    ) {}

    @Post('modules/:moduleId/evaluations')
    @ApiOperation({
        summary: 'Crear una evaluación para un módulo',
        description:
            'La evaluación se crea como borrador, sin preguntas y con puntaje máximo igual a cero.',
    })
    @ApiParam({
        name: 'moduleId',
        description: 'UUID del módulo educativo',
    })
    @ApiBody({ type: CreateEvaluationDto })
    @ApiCreatedResponse({
        description: 'Evaluación creada correctamente',
        schema: {
            example: evaluationExample,
        },
    })
    @ApiBadRequestResponse({
        description: 'Datos o fechas de evaluación inválidos',
    })
    @ApiNotFoundResponse({
        description: 'Módulo educativo no encontrado',
    })
    async create(
        @Param('moduleId', ParseUUIDPipe)
        moduleId: string,
        @Body() dto: CreateEvaluationDto,
    ) {
        return await this.evaluationsService.create(
            moduleId,
            dto,
        );
    }

    @Get('modules/:moduleId/evaluations')
    @ApiOperation({
        summary: 'Obtener todas las evaluaciones de un módulo',
        description:
            'Incluye evaluaciones publicadas y borradores, junto con su cantidad de preguntas y puntaje máximo.',
    })
    @ApiParam({
        name: 'moduleId',
        description: 'UUID del módulo educativo',
    })
    @ApiOkResponse({
        description: 'Evaluaciones obtenidas correctamente',
        schema: {
            example: [
                evaluationExample,
                publishedEvaluationExample,
            ],
        },
    })
    @ApiNotFoundResponse({
        description: 'Módulo educativo no encontrado',
    })
    async findByModule(
        @Param('moduleId', ParseUUIDPipe)
        moduleId: string,
    ) {
        return await this.evaluationsService
            .findByModuleAdmin(moduleId);
    }

    @Get('evaluations/:evaluationId')
    @ApiOperation({
        summary: 'Obtener cualquier evaluación por ID',
        description:
            'Incluye cantidad de preguntas y puntaje máximo calculado dinámicamente.',
    })
    @ApiParam({
        name: 'evaluationId',
        description: 'UUID de la evaluación',
    })
    @ApiOkResponse({
        description: 'Evaluación obtenida correctamente',
        schema: {
            example: evaluationExample,
        },
    })
    @ApiNotFoundResponse({
        description: 'Evaluación no encontrada',
    })
    async findOne(
        @Param('evaluationId', ParseUUIDPipe)
        evaluationId: string,
    ) {
        const { modulo, ...evaluation } =
            await this.evaluationsService.findOneAdmin(
                evaluationId,
            );

        return evaluation;
    }

    @Patch('evaluations/:evaluationId')
    @ApiOperation({
        summary: 'Actualizar una evaluación',
        description:
            'Solo permite modificar evaluaciones no publicadas y sin intentos registrados.',
    })
    @ApiParam({
        name: 'evaluationId',
        description: 'UUID de la evaluación',
    })
    @ApiBody({ type: UpdateEvaluationDto })
    @ApiOkResponse({
        description: 'Evaluación actualizada correctamente',
        schema: {
            example: evaluationExample,
        },
    })
    @ApiBadRequestResponse({
        description:
            'Datos inválidos, evaluación publicada o con intentos registrados',
    })
    @ApiNotFoundResponse({
        description: 'Evaluación no encontrada',
    })
    async update(
        @Param('evaluationId', ParseUUIDPipe)
        evaluationId: string,
        @Body() dto: UpdateEvaluationDto,
    ) {
        return await this.evaluationsService.update(
            evaluationId,
            dto,
        );
    }

    @Patch('evaluations/:evaluationId/publish')
    @ApiOperation({
        summary: 'Publicar una evaluación',
        description:
            'Publica una evaluación previamente creada como borrador. Debe contener al menos una pregunta, dos opciones por pregunta, exactamente una respuesta correcta por pregunta, puntajes positivos y fechas válidas. No permite publicar evaluaciones vencidas.',
    })
    @ApiParam({
        name: 'evaluationId',
        description: 'UUID de la evaluación',
    })
    @ApiOkResponse({
        description: 'Evaluación publicada correctamente',
        schema: {
            example: publishedEvaluationExample,
        },
    })
    @ApiBadRequestResponse({
        description:
            'Evaluación ya publicada, con intentos registrados, vencida, sin preguntas o con preguntas inválidas',
    })
    @ApiNotFoundResponse({
        description: 'Evaluación no encontrada',
    })
    async publish(
        @Param('evaluationId', ParseUUIDPipe)
        evaluationId: string,
    ) {
        return await this.evaluationsService.publish(
            evaluationId,
        );
    }

    @Patch('evaluations/:evaluationId/unpublish')
    @ApiOperation({
        summary: 'Despublicar una evaluación',
        description: 'Devuelve la evaluación a borrador únicamente si no tiene intentos registrados.',
    })
    @ApiParam({ name: 'evaluationId', description: 'UUID de la evaluación', format: 'uuid' })
    @ApiOkResponse({
        description: 'Evaluación despublicada correctamente',
        schema: { example: { ...publishedEvaluationExample, activo: false } },
    })
    @ApiBadRequestResponse({
        description: 'Evaluación ya despublicada o con intentos registrados',
    })
    @ApiNotFoundResponse({ description: 'Evaluación no encontrada' })
    async unpublish(
        @Param('evaluationId', ParseUUIDPipe) evaluationId: string,
    ) {
        return await this.evaluationsService.unpublish(evaluationId);
    }

    @Delete('evaluations/:evaluationId')
    @ApiOperation({
        summary: 'Eliminar una evaluación',
        description:
            'Solo permite eliminar evaluaciones no publicadas y sin intentos registrados. Elimina también sus preguntas y opciones.',
    })
    @ApiParam({
        name: 'evaluationId',
        description: 'UUID de la evaluación',
    })
    @ApiOkResponse({
        description: 'Evaluación eliminada correctamente',
        schema: {
            example: {
                id: evaluationExample.id,
            },
        },
    })
    @ApiBadRequestResponse({
        description:
            'No se puede eliminar una evaluación publicada o con intentos registrados',
    })
    @ApiNotFoundResponse({
        description: 'Evaluación no encontrada',
    })
    async remove(
        @Param('evaluationId', ParseUUIDPipe)
        evaluationId: string,
    ) {
        return await this.evaluationsService.remove(
            evaluationId,
        );
    }
}
