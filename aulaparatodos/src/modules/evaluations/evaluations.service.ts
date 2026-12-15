import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { EvaluationsRepository, EvaluationWithSummary } from './evaluations.repository';
import { ModulesService } from '../modules/modules.service';
import { Evaluation } from './entities/evaluation.entity';
import { CreateEvaluationDto, UpdateEvaluationDto } from './dto/evaluations.dto';
import { LessonProgressService, evaluationProgressReadiness } from '../lesson-progress/lesson-progress.service';

@Injectable()
export class EvaluationsService {
    constructor(
        private readonly evaluationsRepository: EvaluationsRepository,
        private readonly modulesService: ModulesService,
        private readonly lessonProgressService: LessonProgressService,
    ) {}

    async create(moduleId: string, dto: CreateEvaluationDto): Promise<EvaluationWithSummary> {
        const modulo = await this.modulesService.findOneAdmin(moduleId);
        const fechaInicio = new Date(dto.fechaInicio);
        const fechaFin = new Date(dto.fechaFin);
        this.validateSchedule(fechaInicio, fechaFin, dto.duracionMinutos);
        const evaluation = await this.evaluationsRepository.create({
            ...dto,
            titulo: dto.titulo.trim(),
            moduloId: modulo.id,
            fechaInicio,
            fechaFin,
            activo: false,
        });
        return { ...evaluation, cantidadPreguntas: 0, puntajeMaximo: 0 };
    }

    async findByModule(moduleId: string, userId: string) {
        await this.modulesService.findOne(moduleId);
        const [evaluations, progress] = await Promise.all([
            this.evaluationsRepository.findByModule(moduleId, true),
            this.lessonProgressService.getModuleProgress(moduleId, userId),
        ]);
        const progresoModulo = evaluationProgressReadiness(progress);
        return evaluations.map((evaluation) => ({
            ...evaluation,
            progresoModulo,
        }));
    }

    async findByModuleAdmin(moduleId: string): Promise<EvaluationWithSummary[]> {
        await this.modulesService.findOneAdmin(moduleId);
        return await this.evaluationsRepository.findByModule(moduleId, false);
    }

    async findOne(id: string): Promise<EvaluationWithSummary> {
        const evaluation = await this.evaluationsRepository.findOne(id);
        if (!evaluation || !evaluation.activo || !evaluation.modulo.curso.activo) {
            throw new NotFoundException('Evaluación no encontrada');
        }
        const summary = await this.evaluationsRepository.getSummary(id);
        return { ...evaluation, ...summary };
    }

    async findOneAdmin(id: string): Promise<EvaluationWithSummary> {
        const evaluation = await this.evaluationsRepository.findOne(id);
        if (!evaluation) {
            throw new NotFoundException('Evaluación no encontrada');
        }
        const summary = await this.evaluationsRepository.getSummary(id);
        return { ...evaluation, ...summary };
    }

    async update(id: string, dto: UpdateEvaluationDto): Promise<EvaluationWithSummary> {
        return await this.evaluationsRepository.update(id, (evaluation) => {
            const fechaInicio = dto.fechaInicio !== undefined
                ? new Date(dto.fechaInicio) : evaluation.fechaInicio;
            const fechaFin = dto.fechaFin !== undefined
                ? new Date(dto.fechaFin) : evaluation.fechaFin;
            const duracionMinutos = dto.duracionMinutos ?? evaluation.duracionMinutos;
            this.validateSchedule(fechaInicio, fechaFin, duracionMinutos);
            return {
                ...dto,
                ...(dto.titulo !== undefined ? { titulo: dto.titulo.trim() } : {}),
                fechaInicio,
                fechaFin,
                duracionMinutos,
            };
        });
    }

    async remove(id: string): Promise<{ id: string }> {
        await this.evaluationsRepository.remove(id);
        return { id };
    }

    async publish(id: string): Promise<EvaluationWithSummary> {
        return await this.evaluationsRepository.publish(id, (evaluation) => {
            this.validatePublicationSchedule(evaluation);
        });
    }

    async unpublish(id: string): Promise<EvaluationWithSummary> {
        return await this.evaluationsRepository.unpublish(id);
    }

    private validatePublicationSchedule(evaluation: Evaluation): void {
        this.validateSchedule(evaluation.fechaInicio, evaluation.fechaFin, evaluation.duracionMinutos);
        if (evaluation.fechaFin.getTime() <= Date.now()) {
            throw new BadRequestException('No se puede publicar una evaluación cuya fecha de finalización ya transcurrió');
        }
    }

    private validateSchedule(fechaInicio: Date, fechaFin: Date, duracionMinutos: number): void {
        if (Number.isNaN(fechaInicio.getTime()) || Number.isNaN(fechaFin.getTime())) {
            throw new BadRequestException('Las fechas de la evaluación no son válidas');
        }
        if (!Number.isInteger(duracionMinutos) || duracionMinutos <= 0) {
            throw new BadRequestException('La duración debe ser un número entero mayor a cero');
        }
        if (fechaFin.getTime() <= fechaInicio.getTime()) {
            throw new BadRequestException('La fecha de fin debe ser posterior a la fecha de inicio');
        }
        const availableMinutes = (fechaFin.getTime() - fechaInicio.getTime()) / 60000;
        if (duracionMinutos > availableMinutes) {
            throw new BadRequestException('La duración del intento no puede superar el período de disponibilidad de la evaluación');
        }
    }
}
