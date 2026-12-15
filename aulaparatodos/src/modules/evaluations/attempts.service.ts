import {
    Injectable,
    ForbiddenException,
    BadRequestException,
    NotFoundException,
    InternalServerErrorException,
    Logger,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { AttemptsRepository } from './attempts.repository';
import { EvaluationAttempt } from './entities/evaluation-attempt.entity';
import { EvaluationAttemptStatus } from './enums/evaluation-attempt-status.enum';
import { SaveStudentAnswerDto } from './dto/attempts.dto';
import { LessonProgressService, evaluationProgressReadiness } from '../lesson-progress/lesson-progress.service';

@Injectable()
export class AttemptsService {
    private readonly logger = new Logger(
        AttemptsService.name,
    );

    constructor(
        private readonly attemptsRepository: AttemptsRepository,
        private readonly lessonProgressService: LessonProgressService,
    ) {}

    async start(
        evaluationId: string,
        userId: string,
    ) {
        const result =
            await this.attemptsRepository.transaction(
                async (manager) => {
                    const evaluation =
                        await this.attemptsRepository.lockEvaluation(
                            manager,
                            evaluationId,
                        );

                    const enrollment =
                        await this.attemptsRepository.validateStudentAccess(
                            manager,
                            userId,
                            evaluation,
                        );

                    const progress =
                        await this.lessonProgressService.getModuleProgressForEnrollment(
                            evaluation.moduloId,
                            enrollment,
                            manager,
                        );
                    const readiness =
                        evaluationProgressReadiness(progress);

                    if (!readiness.habilitada) {
                        throw new ForbiddenException(
                            readiness.clasesRequeridas === 0
                                ? 'La evaluación no se habilita porque el módulo no tiene clases accesibles requeridas'
                                : `Completá las ${readiness.clasesPendientes} clases requeridas pendientes antes de iniciar la evaluación`,
                        );
                    }

                    const attempts =
                        await this.attemptsRepository.findByEvaluationAndEnrollment(
                            manager,
                            evaluationId,
                            enrollment.id,
                        );

                    await this.processExpiredAttempts(
                        manager,
                        attempts,
                    );

                    const now = new Date();

                    const activeAttempt = attempts.find(
                        (attempt) =>
                            attempt.estado ===
                            EvaluationAttemptStatus.EN_PROGRESO,
                    );

                    if (activeAttempt) {
                        if (
                            activeAttempt.fechaLimite.getTime() >
                            now.getTime()
                        ) {
                            return {
                                data: await this.buildAttemptDetail(
                                    manager,
                                    activeAttempt,
                                ),
                            };
                        }

                        await this.correctAttempt(
                            manager,
                            activeAttempt,
                            EvaluationAttemptStatus.EXPIRADO,
                            activeAttempt.fechaLimite,
                        );
                    }

                    const alreadyApproved = attempts.some(
                        (attempt) =>
                            attempt.aprobado === true,
                    );

                    if (alreadyApproved) {
                        return {
                            error:
                                'Ya aprobaste esta evaluación',
                        };
                    }

                    if (
                        now.getTime() <
                        evaluation.fechaInicio.getTime()
                    ) {
                        return {
                            error:
                                'La evaluación todavía no está disponible',
                        };
                    }

                    if (
                        now.getTime() >=
                        evaluation.fechaFin.getTime()
                    ) {
                        return {
                            error:
                                'La evaluación ya finalizó',
                        };
                    }

                    if (
                        attempts.length >=
                        evaluation.intentosMaximos
                    ) {
                        return {
                            error:
                                'Agotaste los intentos disponibles',
                        };
                    }

                    const questions =
                        await this.attemptsRepository.getQuestions(
                            manager,
                            evaluationId,
                        );

                    if (questions.length === 0) {
                        return {
                            error:
                                'La evaluación no contiene preguntas',
                        };
                    }

                    const totalCents = questions.reduce(
                        (total, question) =>
                            total +
                            Math.round(question.puntaje * 100),
                        0,
                    );

                    if (
                        !Number.isSafeInteger(totalCents) ||
                        totalCents <= 0 ||
                        totalCents > 99999999999999
                    ) {
                        return {
                            error:
                                'El puntaje máximo de la evaluación no es válido',
                        };
                    }

                    const fechaInicio = new Date();

                    const fechaLimite = new Date(
                        Math.min(
                            fechaInicio.getTime() +
                                evaluation.duracionMinutos *
                                    60 *
                                    1000,
                            evaluation.fechaFin.getTime(),
                        ),
                    );

                    if (
                        fechaLimite.getTime() <=
                        fechaInicio.getTime()
                    ) {
                        return {
                            error:
                                'La evaluación ya finalizó',
                        };
                    }

                    const numeroIntento =
                        attempts.reduce(
                            (max, attempt) =>
                                Math.max(
                                    max,
                                    attempt.numeroIntento,
                                ),
                            0,
                        ) + 1;

                    const attempt =
                        await this.attemptsRepository.createAttempt(
                            manager,
                            {
                                evaluacionId: evaluation.id,
                                inscripcionId: enrollment.id,
                                numeroIntento,
                                fechaInicio,
                                fechaLimite,
                                fechaFin: null,
                                estado:
                                    EvaluationAttemptStatus.EN_PROGRESO,
                                puntajeObtenido: null,
                                puntajeMaximo:
                                    totalCents / 100,
                                porcentajeAprobacion:
                                    evaluation.porcentajeAprobacion,
                                calificacion: null,
                                aprobado: null,
                            },
                        );

                    return {
                        data: await this.buildAttemptDetail(
                            manager,
                            attempt,
                        ),
                    };
                },
            );

        if (result.error) {
            throw new BadRequestException(
                result.error,
            );
        }

        return result.data;
    }

    async findByEvaluation(
        evaluationId: string,
        userId: string,
    ) {
        return await this.attemptsRepository.transaction(
            async (manager) => {
                const evaluation =
                    await this.attemptsRepository.lockEvaluation(
                        manager,
                        evaluationId,
                    );

                const enrollment =
                    await this.attemptsRepository.validateStudentAccess(
                        manager,
                        userId,
                        evaluation,
                    );

                const attempts =
                    await this.attemptsRepository.findByEvaluationAndEnrollment(
                        manager,
                        evaluationId,
                        enrollment.id,
                    );

                await this.processExpiredAttempts(
                    manager,
                    attempts,
                );

                return attempts.map((attempt) =>
                    this.serializeAttempt(attempt),
                );
            },
        );
    }

    async findOne(
        attemptId: string,
        userId: string,
    ) {
        return await this.withStudentAttempt(
            attemptId,
            userId,
            async (manager, attempt) => {
                await this.expireIfNecessary(
                    manager,
                    attempt,
                );

                return await this.buildAttemptDetail(
                    manager,
                    attempt,
                );
            },
        );
    }

    async saveAnswer(
        attemptId: string,
        questionId: string,
        userId: string,
        dto: SaveStudentAnswerDto,
    ) {
        const result = await this.withStudentAttempt(
            attemptId,
            userId,
            async (manager, attempt) => {
                await this.expireIfNecessary(
                    manager,
                    attempt,
                );

                if (
                    attempt.estado !==
                    EvaluationAttemptStatus.EN_PROGRESO
                ) {
                    return {
                        error:
                            'El intento ya no admite respuestas',
                    };
                }

                const answer =
                    await this.attemptsRepository.saveAnswer(
                        manager,
                        attempt,
                        questionId,
                        dto.opcionId,
                    );

                if (
                    attempt.fechaLimite.getTime() <=
                    Date.now()
                ) {
                    // La transacción se revierte si la respuesta
                    // no pudo guardarse dentro del tiempo.
                    throw new BadRequestException(
                        'El tiempo disponible se agotó',
                    );
                }

                return {
                    data: {
                        id: answer.id,
                        intentoId: answer.intentoId,
                        preguntaId: answer.preguntaId,
                        opcionId: answer.opcionId,
                        updatedAt: answer.updatedAt,
                    },
                };
            },
        );

        if (result.error) {
            throw new BadRequestException(
                result.error,
            );
        }

        return result.data;
    }

    async removeAnswer(
        attemptId: string,
        questionId: string,
        userId: string,
    ) {
        const result = await this.withStudentAttempt(
            attemptId,
            userId,
            async (manager, attempt) => {
                await this.expireIfNecessary(
                    manager,
                    attempt,
                );

                if (
                    attempt.estado !==
                    EvaluationAttemptStatus.EN_PROGRESO
                ) {
                    return {
                        error:
                            'El intento ya no admite modificaciones',
                    };
                }

                const questions =
                    await this.attemptsRepository.getQuestions(
                        manager,
                        attempt.evaluacionId,
                    );

                const questionExists = questions.some(
                    (question) =>
                        question.id === questionId,
                );

                if (!questionExists) {
                    throw new NotFoundException(
                        'La pregunta no pertenece a esta evaluación',
                    );
                }

                await this.attemptsRepository.removeAnswer(
                    manager,
                    attempt.id,
                    questionId,
                );

                if (
                    attempt.fechaLimite.getTime() <=
                    Date.now()
                ) {
                    throw new BadRequestException(
                        'El tiempo disponible se agotó',
                    );
                }

                return {
                    data: {
                        intentoId: attempt.id,
                        preguntaId: questionId,
                        eliminada: true,
                    },
                };
            },
        );

        if (result.error) {
            throw new BadRequestException(
                result.error,
            );
        }

        return result.data;
    }

    async finish(
        attemptId: string,
        userId: string,
    ) {
        return await this.withStudentAttempt(
            attemptId,
            userId,
            async (manager, attempt) => {
                await this.expireIfNecessary(
                    manager,
                    attempt,
                );

                if (
                    attempt.estado ===
                    EvaluationAttemptStatus.EN_PROGRESO
                ) {
                    const now = new Date();

                    const expired =
                        now.getTime() >=
                        attempt.fechaLimite.getTime();

                    await this.correctAttempt(
                        manager,
                        attempt,
                        expired
                            ? EvaluationAttemptStatus.EXPIRADO
                            : EvaluationAttemptStatus.FINALIZADO,
                        expired
                            ? attempt.fechaLimite
                            : now,
                    );
                }

                return this.serializeAttempt(
                    attempt,
                );
            },
        );
    }

    async getResult(
        evaluationId: string,
        userId: string,
    ) {
        return await this.attemptsRepository.transaction(
            async (manager) => {
                const evaluation =
                    await this.attemptsRepository.lockEvaluation(
                        manager,
                        evaluationId,
                    );

                const enrollment =
                    await this.attemptsRepository.validateStudentAccess(
                        manager,
                        userId,
                        evaluation,
                    );

                const attempts =
                    await this.attemptsRepository.findByEvaluationAndEnrollment(
                        manager,
                        evaluationId,
                        enrollment.id,
                    );

                await this.processExpiredAttempts(
                    manager,
                    attempts,
                );

                const completedAttempts = attempts.filter(
                    (attempt) =>
                        attempt.estado !==
                            EvaluationAttemptStatus.EN_PROGRESO &&
                        attempt.calificacion !== null,
                );

                const bestAttempt =
                    completedAttempts.reduce<EvaluationAttempt | null>(
                        (best, current) => {
                            if (!best) {
                                return current;
                            }

                            return (
                                current.calificacion ?? 0
                            ) >
                                (best.calificacion ?? 0)
                                ? current
                                : best;
                        },
                        null,
                    );

                const approved = completedAttempts.some(
                    (attempt) =>
                        attempt.aprobado === true,
                );

                const activeAttempt = attempts.find(
                    (attempt) =>
                        attempt.estado ===
                        EvaluationAttemptStatus.EN_PROGRESO,
                );

                const remainingAttempts = Math.max(
                    0,
                    evaluation.intentosMaximos -
                        attempts.length,
                );

                const now = Date.now();

                const available =
                    now >=
                        evaluation.fechaInicio.getTime() &&
                    now <
                        evaluation.fechaFin.getTime();

                return {
                    evaluacionId: evaluation.id,
                    intentosMaximos:
                        evaluation.intentosMaximos,
                    intentosRealizados: attempts.length,
                    intentosFinalizados:
                        completedAttempts.length,
                    intentosRestantes:
                        remainingAttempts,
                    mejorCalificacion:
                        bestAttempt?.calificacion ?? null,
                    mejorIntentoId:
                        bestAttempt?.id ?? null,
                    aprobado: approved,
                    intentoEnProgresoId:
                        activeAttempt?.id ?? null,
                    puedeIniciarNuevoIntento:
                        available &&
                        !approved &&
                        !activeAttempt &&
                        remainingAttempts > 0,
                    puedeContinuarIntento:
                        !!activeAttempt &&
                        activeAttempt.fechaLimite.getTime() >
                            now,
                    porcentajeAprobacion:
                        evaluation.porcentajeAprobacion,
                };
            },
        );
    }

    async correctExpiredAttempts(
        limit = 100,
    ): Promise<number> {
        const expiredAttempts =
            await this.attemptsRepository.findExpiredAttempts(
                new Date(),
                limit,
            );

        let corrected = 0;

        for (const expiredAttempt of expiredAttempts) {
            try {
                const wasCorrected =
                    await this.attemptsRepository.transaction(
                        async (manager) => {
                            await this.attemptsRepository.lockEvaluation(
                                manager,
                                expiredAttempt.evaluacionId,
                            );

                            const attempt =
                                await this.attemptsRepository.lockAttempt(
                                    manager,
                                    expiredAttempt.id,
                                );

                            return await this.expireIfNecessary(
                                manager,
                                attempt,
                            );
                        },
                    );

                if (wasCorrected) {
                    corrected++;
                }
            } catch (error) {
                this.logger.error(
                    `No se pudo corregir el intento ${expiredAttempt.id}`,
                    error instanceof Error
                        ? error.stack
                        : String(error),
                );
            }
        }

        return corrected;
    }

    private async withStudentAttempt<T>(
        attemptId: string,
        userId: string,
        operation: (
            manager: EntityManager,
            attempt: EvaluationAttempt,
        ) => Promise<T>,
    ): Promise<T> {
        const existingAttempt =
            await this.attemptsRepository.findOne(
                attemptId,
            );

        if (!existingAttempt) {
            throw new NotFoundException(
                'Intento de evaluación no encontrado',
            );
        }

        return await this.attemptsRepository.transaction(
            async (manager) => {
                const evaluation =
                    await this.attemptsRepository.lockEvaluation(
                        manager,
                        existingAttempt.evaluacionId,
                    );

                const enrollment =
                    await this.attemptsRepository.validateStudentAccess(
                        manager,
                        userId,
                        evaluation,
                    );

                const attempt =
                    await this.attemptsRepository.lockAttempt(
                        manager,
                        attemptId,
                    );

                await this.attemptsRepository.validateAttemptOwnership(
                    manager,
                    attempt,
                    enrollment.id,
                );

                return await operation(
                    manager,
                    attempt,
                );
            },
        );
    }

    // Uso interno: el llamador debe mantener el bloqueo de la evaluación
    // durante toda la transacción.
    async refreshExpiredAttempts(
        manager: EntityManager,
        attempts: EvaluationAttempt[],
    ): Promise<void> {
        await this.processExpiredAttempts(manager, attempts);
    }

    private async processExpiredAttempts(
        manager: EntityManager,
        attempts: EvaluationAttempt[],
    ): Promise<void> {
        for (const attempt of attempts) {
            await this.expireIfNecessary(
                manager,
                attempt,
            );
        }
    }

    private async expireIfNecessary(
        manager: EntityManager,
        attempt: EvaluationAttempt,
    ): Promise<boolean> {
        if (
            attempt.estado !==
            EvaluationAttemptStatus.EN_PROGRESO
        ) {
            return false;
        }

        if (
            attempt.fechaLimite.getTime() >
            Date.now()
        ) {
            return false;
        }

        await this.correctAttempt(
            manager,
            attempt,
            EvaluationAttemptStatus.EXPIRADO,
            attempt.fechaLimite,
        );

        return true;
    }

    private async correctAttempt(
        manager: EntityManager,
        attempt: EvaluationAttempt,
        status: EvaluationAttemptStatus,
        finishedAt: Date,
    ): Promise<void> {
        if (
            attempt.estado !==
            EvaluationAttemptStatus.EN_PROGRESO
        ) {
            return;
        }

        const questions =
            await this.attemptsRepository.getQuestions(
                manager,
                attempt.evaluacionId,
                true,
            );

        const answers =
            await this.attemptsRepository.getAnswers(
                manager,
                attempt.id,
            );

        const questionsById = new Map(
            questions.map((question) => [
                question.id,
                question,
            ]),
        );

        const totalCents = questions.reduce(
            (total, question) =>
                total +
                Math.round(question.puntaje * 100),
            0,
        );

        const expectedTotalCents = Math.round(
            attempt.puntajeMaximo * 100,
        );

        if (
            totalCents <= 0 ||
            totalCents !== expectedTotalCents
        ) {
            throw new InternalServerErrorException(
                'El puntaje de la evaluación no coincide con el registrado en el intento',
            );
        }

        for (const question of questions) {
            const correctOptions =
                question.opciones.filter(
                    (option) =>
                        option.esCorrecta === true,
                );

            if (correctOptions.length !== 1) {
                throw new InternalServerErrorException(
                    'La evaluación contiene una pregunta inválida',
                );
            }
        }

        let obtainedCents = 0;

        for (const answer of answers) {
            const question = questionsById.get(
                answer.preguntaId,
            );

            if (!question) {
                throw new InternalServerErrorException(
                    'Se encontró una respuesta asociada a una pregunta inválida',
                );
            }

            const selectedOption =
                question.opciones.find(
                    (option) =>
                        option.id === answer.opcionId,
                );

            if (!selectedOption) {
                throw new InternalServerErrorException(
                    'Se encontró una opción de respuesta inválida',
                );
            }

            const isCorrect =
                selectedOption.esCorrecta === true;

            const questionCents = isCorrect
                ? Math.round(question.puntaje * 100)
                : 0;

            answer.esCorrecta = isCorrect;

            answer.puntajeObtenido =
                questionCents / 100;

            obtainedCents += questionCents;
        }

        if (obtainedCents > totalCents) {
            throw new InternalServerErrorException(
                'El puntaje obtenido supera el máximo permitido',
            );
        }

        const numerator =
            BigInt(obtainedCents) * BigInt(10000);

        const denominator = BigInt(totalCents);

        const gradeHundredths = Number(
            (numerator * BigInt(2) + denominator) /
                (denominator * BigInt(2)),
        );

        const grade = gradeHundredths / 100;

        const thresholdHundredths = Math.round(
            attempt.porcentajeAprobacion * 100,
        );

        attempt.estado = status;
        attempt.fechaFin = finishedAt;
        attempt.puntajeObtenido =
            obtainedCents / 100;
        attempt.calificacion = grade;
        attempt.aprobado =
            gradeHundredths >= thresholdHundredths;

        await this.attemptsRepository.saveCorrectedAnswers(
            manager,
            answers,
        );

        await this.attemptsRepository.saveAttempt(
            manager,
            attempt,
        );
    }

    private async buildAttemptDetail(
        manager: EntityManager,
        attempt: EvaluationAttempt,
    ) {
        const base = this.serializeAttempt(
            attempt,
        );

        if (
            attempt.estado !==
            EvaluationAttemptStatus.EN_PROGRESO
        ) {
            return {
                ...base,
                preguntas: [],
            };
        }

        const questions =
            await this.attemptsRepository.getQuestions(
                manager,
                attempt.evaluacionId,
            );

        const answers =
            await this.attemptsRepository.getAnswers(
                manager,
                attempt.id,
            );

        const answersByQuestion = new Map(
            answers.map((answer) => [
                answer.preguntaId,
                answer.opcionId,
            ]),
        );

        return {
            ...base,
            preguntas: questions.map(
                (question) => ({
                    id: question.id,
                    enunciado: question.enunciado,
                    puntaje: question.puntaje,
                    orden: question.orden,
                    opcionSeleccionadaId:
                        answersByQuestion.get(
                            question.id,
                        ) ?? null,
                    opciones: question.opciones.map(
                        (option) => ({
                            id: option.id,
                            texto: option.texto,
                            orden: option.orden,
                        }),
                    ),
                }),
            ),
        };
    }

    private serializeAttempt(
        attempt: EvaluationAttempt,
    ) {
        return {
            id: attempt.id,
            evaluacionId: attempt.evaluacionId,
            numeroIntento: attempt.numeroIntento,
            estado: attempt.estado,
            fechaInicio: attempt.fechaInicio,
            fechaLimite: attempt.fechaLimite,
            fechaFin: attempt.fechaFin,
            puntajeMaximo: attempt.puntajeMaximo,
            puntajeObtenido: attempt.puntajeObtenido,
            porcentajeAprobacion:
                attempt.porcentajeAprobacion,
            calificacion: attempt.calificacion,
            aprobado: attempt.aprobado,
            segundosRestantes:
                attempt.estado ===
                EvaluationAttemptStatus.EN_PROGRESO
                    ? Math.max(
                          0,
                          Math.ceil(
                              (
                                  attempt.fechaLimite.getTime() -
                                  Date.now()
                              ) / 1000,
                          ),
                      )
                    : 0,
        };
    }
}
