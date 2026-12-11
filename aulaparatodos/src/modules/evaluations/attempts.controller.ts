import {
    Controller,
    Get,
    Post,
    Put,
    Delete,
    Body,
    Param,
    Req,
    ParseUUIDPipe,
    UseGuards,
    HttpCode,
    HttpStatus,
} from '@nestjs/common';

import {
    ApiTags,
    ApiBearerAuth,
    ApiOperation,
    ApiParam,
    ApiBody,
    ApiOkResponse,
    ApiBadRequestResponse,
    ApiUnauthorizedResponse,
    ApiForbiddenResponse,
    ApiNotFoundResponse,
} from '@nestjs/swagger';

import { AttemptsService } from './attempts.service';
import { SaveStudentAnswerDto } from './dto/attempts.dto';

import { JwtAuthGuard } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/user.entity';

const attemptExample = {
    id: '11111111-1111-4111-8111-111111111111',
    evaluacionId: '22222222-2222-4222-8222-222222222222',
    numeroIntento: 1,
    estado: 'in_progress',
    fechaInicio: '2026-12-15T13:00:00.000Z',
    fechaLimite: '2026-12-15T14:00:00.000Z',
    fechaFin: null,
    puntajeMaximo: 100,
    puntajeObtenido: null,
    porcentajeAprobacion: 70,
    calificacion: null,
    aprobado: null,
    segundosRestantes: 3600,
};

const attemptDetailExample = {
    ...attemptExample,
    preguntas: [
        {
            id: '33333333-3333-4333-8333-333333333333',
            enunciado: '¿Qué es una API?',
            puntaje: 100,
            orden: 1,
            opcionSeleccionadaId: null,
            opciones: [
                {
                    id: '44444444-4444-4444-8444-444444444444',
                    texto: 'Una interfaz de programación',
                    orden: 1,
                },
                {
                    id: '55555555-5555-4555-8555-555555555555',
                    texto: 'Una base de datos',
                    orden: 2,
                },
            ],
        },
    ],
};

const completedAttemptExample = {
    ...attemptExample,
    estado: 'completed',
    fechaFin: '2026-12-15T13:45:00.000Z',
    puntajeObtenido: 100,
    calificacion: 100,
    aprobado: true,
    segundosRestantes: 0,
};

@ApiTags('Evaluations - Attempts')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
    description: 'Token inválido, vencido o sesión cerrada',
})
@ApiForbiddenResponse({
    description:
        'El usuario no tiene los permisos necesarios para acceder a la evaluación o al intento',
})
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ALUMNO)
@Controller()
export class AttemptsController {
    constructor(
        private readonly attemptsService: AttemptsService,
    ) {}

    @Post('evaluations/:evaluationId/attempts')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Iniciar o recuperar un intento',
        description:
            'Inicia un nuevo intento si la evaluación está disponible, el estudiante tiene intentos restantes y todavía no aprobó. Si existe un intento vigente, devuelve ese mismo intento.',
    })
    @ApiParam({
        name: 'evaluationId',
        description: 'UUID de la evaluación',
        format: 'uuid',
    })
    @ApiOkResponse({
        description: 'Intento iniciado o recuperado correctamente',
        schema: {
            example: attemptDetailExample,
        },
    })
    @ApiBadRequestResponse({
        description:
            'Evaluación fuera de horario, intentos agotados o evaluación previamente aprobada',
    })
    @ApiNotFoundResponse({
        description: 'Evaluación no encontrada o no disponible',
    })
    async start(
        @Param('evaluationId', ParseUUIDPipe)
        evaluationId: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return await this.attemptsService.start(
            evaluationId,
            request.user.sub,
        );
    }

    @Get('evaluations/:evaluationId/attempts')
    @ApiOperation({
        summary: 'Consultar historial de intentos propios',
        description:
            'Devuelve los intentos realizados por el estudiante autenticado. Los intentos vencidos pendientes de corrección se procesan antes de devolver el resultado.',
    })
    @ApiParam({
        name: 'evaluationId',
        description: 'UUID de la evaluación',
        format: 'uuid',
    })
    @ApiOkResponse({
        description: 'Historial de intentos',
        schema: {
            example: [completedAttemptExample],
        },
    })
    @ApiNotFoundResponse({
        description: 'Evaluación no encontrada',
    })
    async findByEvaluation(
        @Param('evaluationId', ParseUUIDPipe)
        evaluationId: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return await this.attemptsService.findByEvaluation(
            evaluationId,
            request.user.sub,
        );
    }

    @Get('attempts/:attemptId')
    @ApiOperation({
        summary: 'Consultar el detalle de un intento',
        description:
            'Devuelve el estado, tiempo restante, preguntas y respuestas seleccionadas de un intento propio vigente. Si está finalizado, devuelve su resultado sin revelar las respuestas correctas.',
    })
    @ApiParam({
        name: 'attemptId',
        description: 'UUID del intento',
        format: 'uuid',
    })
    @ApiOkResponse({
        description: 'Detalle del intento',
        schema: {
            example: attemptDetailExample,
        },
    })
    @ApiNotFoundResponse({
        description: 'Intento no encontrado',
    })
    async findOne(
        @Param('attemptId', ParseUUIDPipe)
        attemptId: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return await this.attemptsService.findOne(
            attemptId,
            request.user.sub,
        );
    }

    @Put('attempts/:attemptId/questions/:questionId/answer')
    @ApiOperation({
        summary: 'Guardar o actualizar una respuesta',
        description:
            'Guarda progresivamente la opción seleccionada por el estudiante. Si ya existe una respuesta para la pregunta, la reemplaza. Solo admite modificaciones durante un intento vigente.',
    })
    @ApiParam({
        name: 'attemptId',
        description: 'UUID del intento',
        format: 'uuid',
    })
    @ApiParam({
        name: 'questionId',
        description: 'UUID de la pregunta',
        format: 'uuid',
    })
    @ApiBody({
        type: SaveStudentAnswerDto,
    })
    @ApiOkResponse({
        description: 'Respuesta guardada correctamente',
        schema: {
            example: {
                id: '66666666-6666-4666-8666-666666666666',
                intentoId: attemptExample.id,
                preguntaId:
                    attemptDetailExample.preguntas[0].id,
                opcionId:
                    attemptDetailExample.preguntas[0]
                        .opciones[0].id,
                updatedAt: '2026-12-15T13:10:00.000Z',
            },
        },
    })
    @ApiBadRequestResponse({
        description:
            'Intento vencido, finalizado u opción inválida',
    })
    @ApiNotFoundResponse({
        description: 'Intento o pregunta no encontrados',
    })
    async saveAnswer(
        @Param('attemptId', ParseUUIDPipe)
        attemptId: string,
        @Param('questionId', ParseUUIDPipe)
        questionId: string,
        @Body() dto: SaveStudentAnswerDto,
        @Req() request: AuthenticatedRequest,
    ) {
        return await this.attemptsService.saveAnswer(
            attemptId,
            questionId,
            request.user.sub,
            dto,
        );
    }

    @Delete('attempts/:attemptId/questions/:questionId/answer')
    @ApiOperation({
        summary: 'Quitar una respuesta seleccionada',
        description:
            'Elimina la respuesta guardada para una pregunta, permitiendo que quede sin responder. Solo está disponible durante un intento vigente.',
    })
    @ApiParam({
        name: 'attemptId',
        description: 'UUID del intento',
        format: 'uuid',
    })
    @ApiParam({
        name: 'questionId',
        description: 'UUID de la pregunta',
        format: 'uuid',
    })
    @ApiOkResponse({
        description: 'Respuesta eliminada correctamente',
        schema: {
            example: {
                intentoId: attemptExample.id,
                preguntaId:
                    attemptDetailExample.preguntas[0].id,
                eliminada: true,
            },
        },
    })
    @ApiBadRequestResponse({
        description: 'El intento ya no admite modificaciones',
    })
    @ApiNotFoundResponse({
        description: 'Intento o pregunta no encontrados',
    })
    async removeAnswer(
        @Param('attemptId', ParseUUIDPipe)
        attemptId: string,
        @Param('questionId', ParseUUIDPipe)
        questionId: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return await this.attemptsService.removeAnswer(
            attemptId,
            questionId,
            request.user.sub,
        );
    }

    @Post('attempts/:attemptId/finish')
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Finalizar y corregir un intento',
        description:
            'Finaliza el intento, corrige automáticamente las respuestas guardadas y devuelve el puntaje, la calificación y el resultado de aprobación. Si el intento ya fue corregido, devuelve el resultado existente.',
    })
    @ApiParam({
        name: 'attemptId',
        description: 'UUID del intento',
        format: 'uuid',
    })
    @ApiOkResponse({
        description: 'Resultado del intento',
        schema: {
            example: completedAttemptExample,
        },
    })
    @ApiNotFoundResponse({
        description: 'Intento no encontrado',
    })
    async finish(
        @Param('attemptId', ParseUUIDPipe)
        attemptId: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return await this.attemptsService.finish(
            attemptId,
            request.user.sub,
        );
    }

    @Get('evaluations/:evaluationId/result')
    @ApiOperation({
        summary: 'Consultar resultado de una evaluación',
        description:
            'Devuelve la mejor calificación obtenida, el estado de aprobación, los intentos realizados y la disponibilidad para iniciar o continuar un intento.',
    })
    @ApiParam({
        name: 'evaluationId',
        description: 'UUID de la evaluación',
        format: 'uuid',
    })
    @ApiOkResponse({
        description: 'Resultado general del estudiante',
        schema: {
            example: {
                evaluacionId: attemptExample.evaluacionId,
                intentosMaximos: 3,
                intentosRealizados: 1,
                intentosFinalizados: 1,
                intentosRestantes: 2,
                mejorCalificacion: 100,
                mejorIntentoId: attemptExample.id,
                aprobado: true,
                intentoEnProgresoId: null,
                puedeIniciarNuevoIntento: false,
                puedeContinuarIntento: false,
                porcentajeAprobacion: 70,
            },
        },
    })
    @ApiNotFoundResponse({
        description: 'Evaluación no encontrada',
    })
    async getResult(
        @Param('evaluationId', ParseUUIDPipe)
        evaluationId: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return await this.attemptsService.getResult(
            evaluationId,
            request.user.sub,
        );
    }
}