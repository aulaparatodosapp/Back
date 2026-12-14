import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiOkResponse, ApiNotFoundResponse, ApiUnauthorizedResponse, ApiForbiddenResponse, ApiBadRequestResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/user.entity';
import { FilterResultsDto } from './dto/results.dto';
import { ResultsService } from './results.service';

@ApiTags('Admin - Evaluation Results')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Usuario no autenticado' })
@ApiForbiddenResponse({ description: 'Se requieren permisos de administrador' })
@ApiNotFoundResponse({ description: 'Evaluación, inscripción o intento no encontrado' })
@ApiBadRequestResponse({ description: 'Parámetros inválidos' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMINISTRADOR)
@Controller('admin')
export class ResultsController {
    constructor(private readonly resultsService: ResultsService) {}

    @Get('evaluations/:evaluationId/results')
    @ApiOperation({ summary: 'Consultar resultados y estadísticas de una evaluación', description: 'Incluye estudiantes habilitados sin intentos. Las estadísticas son globales; la lista admite filtros y paginación.' })
    @ApiOkResponse({ description: 'Resultados obtenidos correctamente' })
    findResults(@Param('evaluationId', ParseUUIDPipe) evaluationId: string, @Query() filters: FilterResultsDto) {
        return this.resultsService.findResults(evaluationId, filters);
    }

    @Get('evaluations/:evaluationId/students/:studentId/attempts')
    @ApiOperation({ summary: 'Consultar historial de intentos de un estudiante' })
    @ApiOkResponse({ description: 'Historial obtenido correctamente' })
    findStudentAttempts(@Param('evaluationId', ParseUUIDPipe) evaluationId: string, @Param('studentId', ParseUUIDPipe) studentId: string) {
        return this.resultsService.findStudentAttempts(evaluationId, studentId);
    }

    @Get('attempts/:attemptId')
    @ApiOperation({ summary: 'Consultar detalle de un intento', description: 'Incluye preguntas y respuestas corregidas una vez finalizado o vencido el intento.' })
    @ApiOkResponse({ description: 'Intento obtenido correctamente' })
    findAttempt(@Param('attemptId', ParseUUIDPipe) attemptId: string) {
        return this.resultsService.findAttempt(attemptId);
    }
}
