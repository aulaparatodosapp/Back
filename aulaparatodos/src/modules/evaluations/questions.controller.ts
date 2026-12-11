import {
    Controller,
    Get,
    Post,
    Patch,
    Delete,
    Body,
    Param,
    ParseUUIDPipe,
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
import { QuestionsService } from './questions.service';
import {
    CreateQuestionDto,
    UpdateQuestionDto,
} from './dto/questions.dto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/user.entity';

const questionExample = {
    id: '828ef6df-8deb-4018-9430-7ba18488e5fd',
    evaluacionId: '761dee18-48bf-4f95-b6f3-48890608d686',
    enunciado: '¿Qué método HTTP permite crear un recurso?',
    puntaje: 20,
    orden: 1,
    opciones: [
        {
            id: '11111111-1111-4111-8111-111111111111',
            preguntaId: '828ef6df-8deb-4018-9430-7ba18488e5fd',
            texto: 'GET',
            esCorrecta: false,
            orden: 1,
        },
        {
            id: '22222222-2222-4222-8222-222222222222',
            preguntaId: '828ef6df-8deb-4018-9430-7ba18488e5fd',
            texto: 'POST',
            esCorrecta: true,
            orden: 2,
        },
    ],
};

@ApiTags('Admin - Questions')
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
export class AdminQuestionsController {
    constructor(
        private readonly questionsService: QuestionsService,
    ) {}

    // ADMIN: Crear pregunta con sus opciones
    @Post('evaluations/:evaluationId/questions')
    @ApiOperation({
        summary: 'Crear una pregunta dentro de una evaluación',
        description:
            'Crea una pregunta junto con sus opciones de respuesta. Debe contener al menos dos opciones y exactamente una respuesta correcta. Solo permite modificar evaluaciones no publicadas.',
    })
    @ApiParam({
        name: 'evaluationId',
        description: 'UUID de la evaluación',
        schema: {
            type: 'string',
            format: 'uuid',
        },
    })
    @ApiBody({
        type: CreateQuestionDto,
    })
    @ApiCreatedResponse({
        description: 'Pregunta creada correctamente',
        schema: {
            example: questionExample,
        },
    })
    @ApiBadRequestResponse({
        description:
            'Datos inválidos, opciones incorrectas, orden no consecutivo o evaluación publicada',
    })
    @ApiNotFoundResponse({
        description: 'Evaluación no encontrada',
    })
    async create(
        @Param('evaluationId', ParseUUIDPipe)
        evaluationId: string,
        @Body() dto: CreateQuestionDto,
    ) {
        return await this.questionsService.create(
            evaluationId,
            dto,
        );
    }

    // ADMIN: Listar preguntas de una evaluación
    @Get('evaluations/:evaluationId/questions')
    @ApiOperation({
        summary: 'Obtener todas las preguntas de una evaluación',
        description:
            'Devuelve las preguntas y sus opciones ordenadas de forma ascendente. Incluye las respuestas correctas para uso administrativo.',
    })
    @ApiParam({
        name: 'evaluationId',
        description: 'UUID de la evaluación',
        schema: {
            type: 'string',
            format: 'uuid',
        },
    })
    @ApiOkResponse({
        description: 'Preguntas obtenidas correctamente',
        schema: {
            example: [questionExample],
        },
    })
    @ApiBadRequestResponse({
        description: 'UUID de la evaluación inválido',
    })
    @ApiNotFoundResponse({
        description: 'Evaluación no encontrada',
    })
    async findByEvaluation(
        @Param('evaluationId', ParseUUIDPipe)
        evaluationId: string,
    ) {
        return await this.questionsService
            .findByEvaluationAdmin(evaluationId);
    }

    // ADMIN: Consultar pregunta por ID
    @Get('questions/:questionId')
    @ApiOperation({
        summary: 'Obtener una pregunta por su ID',
        description:
            'Devuelve el enunciado, puntaje, orden y opciones de respuesta, incluyendo la opción correcta.',
    })
    @ApiParam({
        name: 'questionId',
        description: 'UUID de la pregunta',
        schema: {
            type: 'string',
            format: 'uuid',
        },
    })
    @ApiOkResponse({
        description: 'Pregunta obtenida correctamente',
        schema: {
            example: questionExample,
        },
    })
    @ApiBadRequestResponse({
        description: 'UUID de la pregunta inválido',
    })
    @ApiNotFoundResponse({
        description: 'Pregunta no encontrada',
    })
    async findOne(
        @Param('questionId', ParseUUIDPipe)
        questionId: string,
    ) {
        return await this.questionsService.findOneAdmin(
            questionId,
        );
    }

    // ADMIN: Actualizar pregunta
    @Patch('questions/:questionId')
    @ApiOperation({
        summary: 'Actualizar una pregunta y sus opciones',
        description:
            'Permite actualizar el enunciado, puntaje, orden y opciones de respuesta. Si se envían opciones, se reemplazan todas las anteriores. Solo permite modificar evaluaciones no publicadas.',
    })
    @ApiParam({
        name: 'questionId',
        description: 'UUID de la pregunta',
        schema: {
            type: 'string',
            format: 'uuid',
        },
    })
    @ApiBody({
        type: UpdateQuestionDto,
    })
    @ApiOkResponse({
        description: 'Pregunta actualizada correctamente',
        schema: {
            example: questionExample,
        },
    })
    @ApiBadRequestResponse({
        description:
            'Datos inválidos, opciones incorrectas, orden fuera del rango permitido o evaluación publicada',
    })
    @ApiNotFoundResponse({
        description: 'Pregunta no encontrada',
    })
    async update(
        @Param('questionId', ParseUUIDPipe)
        questionId: string,
        @Body() dto: UpdateQuestionDto,
    ) {
        return await this.questionsService.update(
            questionId,
            dto,
        );
    }

    // ADMIN: Eliminar pregunta
    @Delete('questions/:questionId')
    @ApiOperation({
        summary: 'Eliminar una pregunta y sus opciones',
        description:
            'Elimina la pregunta y sus opciones de respuesta. Las preguntas restantes se reordenan automáticamente. Solo permite eliminar preguntas de evaluaciones no publicadas.',
    })
    @ApiParam({
        name: 'questionId',
        description: 'UUID de la pregunta',
        schema: {
            type: 'string',
            format: 'uuid',
        },
    })
    @ApiOkResponse({
        description: 'Pregunta eliminada correctamente',
        schema: {
            example: {
                id: questionExample.id,
            },
        },
    })
    @ApiBadRequestResponse({
        description:
            'UUID inválido o evaluación publicada',
    })
    @ApiNotFoundResponse({
        description: 'Pregunta no encontrada',
    })
    async remove(
        @Param('questionId', ParseUUIDPipe)
        questionId: string,
    ) {
        return await this.questionsService.remove(
            questionId,
        );
    }
}