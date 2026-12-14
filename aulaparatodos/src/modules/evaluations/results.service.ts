import { Injectable, NotFoundException } from '@nestjs/common';
import { Evaluation } from './entities/evaluation.entity';
import { EvaluationAttempt } from './entities/evaluation-attempt.entity';
import { EvaluationAttemptStatus } from './enums/evaluation-attempt-status.enum';
import { FilterResultsDto, EvaluationResultStatus } from './dto/results.dto';
import { AttemptsRepository } from './attempts.repository';
import { AttemptsService } from './attempts.service';
import { ResultsRepository } from './results.repository';
import { CourseEnrollment } from '../../course-enrollments/entities/course-enrollment.entity';
import { CourseModule } from '../modules/entities/course-module.entity';
import { EntityManager } from 'typeorm';

@Injectable()
export class ResultsService {
    constructor(
        private readonly resultsRepository: ResultsRepository,
        private readonly attemptsRepository: AttemptsRepository,
        private readonly attemptsService: AttemptsService,
    ) {}

    async findResults(evaluationId: string, filters: FilterResultsDto) {
        return this.attemptsRepository.transaction(async (manager) => {
            const evaluation = await this.loadEvaluation(manager, evaluationId);
            const enrollments = await this.resultsRepository.findEligibleEnrollments(manager, evaluation);
            const attempts = await this.resultsRepository.findAttemptsByEvaluation(manager, evaluationId);
            await this.attemptsService.refreshExpiredAttempts(manager, attempts);
            const grouped = new Map<string, EvaluationAttempt[]>();
            for (const attempt of attempts) {
                const group = grouped.get(attempt.inscripcionId) ?? [];
                group.push(attempt);
                grouped.set(attempt.inscripcionId, group);
            }
            const now = Date.now();
            const rows = enrollments.map(enrollment => this.summarize(evaluation, enrollment, grouped.get(enrollment.id) ?? [], now));
            const grades = rows.flatMap(row => row.mejorCalificacion === null ? [] : [row.mejorCalificacion]);
            const count = (status: EvaluationResultStatus) => rows.filter(row => row.estado === status).length;
            const search = filters.search?.trim().toLowerCase();
            const filtered = rows.filter(row =>
                (!filters.status || row.estado === filters.status) &&
                (!search || `${row.nombre} ${row.apellido ?? ''} ${row.email}`.toLowerCase().includes(search))
            );
            const page = filters.page ?? 1;
            const limit = filters.limit ?? 10;
            return {
                evaluacionId: evaluation.id,
                titulo: evaluation.titulo,
                porcentajeAprobacion: evaluation.porcentajeAprobacion,
                estadisticas: {
                    totalEstudiantes: rows.length,
                    aprobados: count(EvaluationResultStatus.APROBADO),
                    desaprobados: count(EvaluationResultStatus.DESAPROBADO),
                    enProgreso: count(EvaluationResultStatus.EN_PROGRESO),
                    sinRendir: count(EvaluationResultStatus.SIN_RENDIR),
                    conReintentoDisponible: count(EvaluationResultStatus.REINTENTO_DISPONIBLE),
                    promedioCalificaciones: grades.length ? Math.round(grades.reduce((a,b) => a+b, 0) / grades.length * 100) / 100 : null,
                },
                data: filtered.slice((page - 1) * limit, page * limit),
                total: filtered.length, page, limit,
                totalPages: Math.ceil(filtered.length / limit),
            };
        });
    }

    async findStudentAttempts(evaluationId: string, studentId: string) {
        return this.attemptsRepository.transaction(async manager => {
            const evaluation = await this.loadEvaluation(manager, evaluationId);
            const enrollment = await this.resultsRepository.findEnrollmentByStudent(manager, evaluation.modulo.cursoId, studentId);
            if (!enrollment) throw new NotFoundException('Inscripción no encontrada');
            const attempts = await this.attemptsRepository.findByEvaluationAndEnrollment(manager, evaluationId, enrollment.id);
            const eligible = await this.resultsRepository.findEligibleEnrollments(manager, evaluation);
            const habilitado = eligible.some(item => item.id === enrollment.id);
            if (!habilitado && !attempts.length) throw new NotFoundException('Estudiante no habilitado para esta evaluación');
            await this.attemptsService.refreshExpiredAttempts(manager, attempts);
            return {
                ...this.summarize(evaluation, enrollment, attempts, Date.now()),
                habilitado,
                intentos: attempts.map(attempt => this.serialize(attempt)),
            };
        });
    }

    async findAttempt(attemptId: string) {
        const existing = await this.attemptsRepository.findOne(attemptId);
        if (!existing) throw new NotFoundException('Intento de evaluación no encontrado');
        return this.attemptsRepository.transaction(async manager => {
            const evaluation = await this.loadEvaluation(manager, existing.evaluacionId);
            const attempt = await this.attemptsRepository.lockAttempt(manager, attemptId);
            await this.attemptsService.refreshExpiredAttempts(manager, [attempt]);
            const enrollment = await manager.findOne(CourseEnrollment, { where: { id: attempt.inscripcionId }, relations: { user: true } });
            if (!enrollment) throw new NotFoundException('Inscripción no encontrada');
            const base = { ...this.serialize(attempt), estudiante: this.student(enrollment) };
            if (attempt.estado === EvaluationAttemptStatus.EN_PROGRESO) return { ...base, preguntas: [] };
            const questions = await this.attemptsRepository.getQuestions(manager, evaluation.id, true);
            const answers = await this.resultsRepository.findCorrectedAnswers(manager, attempt.id);
            const byQuestion = new Map(answers.map(answer => [answer.preguntaId, answer]));
            return {
                ...base,
                preguntas: questions.map(question => {
                    const answer = byQuestion.get(question.id);
                    return {
                        id: question.id, enunciado: question.enunciado, orden: question.orden,
                        puntaje: question.puntaje,
                        opcionSeleccionadaId: answer?.opcionId ?? null,
                        opcionCorrectaId: question.opciones.find(option => option.esCorrecta)?.id ?? null,
                        esCorrecta: answer?.esCorrecta ?? false,
                        puntajeObtenido: answer?.puntajeObtenido ?? 0,
                        opciones: question.opciones.map(option => ({ id: option.id, texto: option.texto, orden: option.orden, esCorrecta: option.esCorrecta })),
                    };
                }),
            };
        });
    }

    private async loadEvaluation(manager: EntityManager, id: string): Promise<Evaluation> {
        const evaluation = await this.attemptsRepository.lockEvaluation(manager, id);
        const modulo = await manager.findOne(CourseModule, { where: { id: evaluation.moduloId }, relations: { curso: true } });
        if (!modulo) throw new NotFoundException('Módulo educativo no encontrado');
        evaluation.modulo = modulo;
        return evaluation;
    }

    private student(enrollment: CourseEnrollment) {
        return { studentId: enrollment.userId, inscripcionId: enrollment.id, nombre: enrollment.user.name, apellido: enrollment.user.lastName, email: enrollment.user.email };
    }

    private summarize(evaluation: Evaluation, enrollment: CourseEnrollment, attempts: EvaluationAttempt[], now: number) {
        const completed = attempts.filter(a => a.estado !== EvaluationAttemptStatus.EN_PROGRESO && a.calificacion !== null);
        const best = completed.reduce<EvaluationAttempt | null>((best, current) => !best || current.calificacion! > best.calificacion! ? current : best, null);
        const approved = completed.some(a => a.aprobado === true);
        const active = attempts.find(a => a.estado === EvaluationAttemptStatus.EN_PROGRESO);
        const remaining = Math.max(0, evaluation.intentosMaximos - attempts.length);
        const estado = approved ? EvaluationResultStatus.APROBADO : active ? EvaluationResultStatus.EN_PROGRESO : !attempts.length ? EvaluationResultStatus.SIN_RENDIR : remaining > 0 && now < evaluation.fechaFin.getTime() ? EvaluationResultStatus.REINTENTO_DISPONIBLE : EvaluationResultStatus.DESAPROBADO;
        return {
            ...this.student(enrollment), intentosRealizados: attempts.length,
            intentosFinalizados: completed.length, intentosMaximos: evaluation.intentosMaximos,
            intentosRestantes: remaining, mejorCalificacion: best?.calificacion ?? null,
            mejorIntentoId: best?.id ?? null, aprobado: approved, estado,
        };
    }

    private serialize(attempt: EvaluationAttempt) {
        return {
            id: attempt.id, evaluacionId: attempt.evaluacionId, numeroIntento: attempt.numeroIntento,
            estado: attempt.estado, fechaInicio: attempt.fechaInicio, fechaLimite: attempt.fechaLimite,
            fechaFin: attempt.fechaFin, puntajeMaximo: attempt.puntajeMaximo,
            puntajeObtenido: attempt.puntajeObtenido, porcentajeAprobacion: attempt.porcentajeAprobacion,
            calificacion: attempt.calificacion, aprobado: attempt.aprobado,
        };
    }
}
