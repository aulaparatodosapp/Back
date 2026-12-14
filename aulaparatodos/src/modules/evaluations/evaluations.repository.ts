import {
    Injectable,
    BadRequestException,
    NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    Repository,
    DataSource,
    EntityManager,
} from 'typeorm';
import { Evaluation } from './entities/evaluation.entity';
import { EvaluationAttempt } from './entities/evaluation-attempt.entity';
import { Course } from '../courses/entities/course.entity';
import { CourseModule } from '../modules/entities/course-module.entity';
import { Question } from './entities/question.entity';

export interface EvaluationSummary {
    cantidadPreguntas: number;
    puntajeMaximo: number;
}

export type EvaluationWithSummary =
    Evaluation & EvaluationSummary;

@Injectable()
export class EvaluationsRepository {
    constructor(
        @InjectRepository(Evaluation)
        private readonly evaluationsRepository: Repository<Evaluation>,
        private readonly dataSource: DataSource,
    ) {}

    async create(
        data: Partial<Evaluation>,
    ): Promise<Evaluation> {
        const evaluation =
            this.evaluationsRepository.create(data);

        return await this.evaluationsRepository.save(
            evaluation,
        );
    }

    async findByModule(
        moduleId: string,
        onlyActive = true,
    ): Promise<EvaluationWithSummary[]> {
        const evaluations =
            await this.evaluationsRepository.find({
                where: {
                    moduloId: moduleId,
                    ...(onlyActive
                        ? { activo: true }
                        : {}),
                },
                order: {
                    fechaInicio: 'ASC',
                    id: 'ASC',
                },
            });

        if (evaluations.length === 0) {
            return [];
        }

        const evaluationIds = evaluations.map(
            (evaluation) => evaluation.id,
        );

        const summaries = await this.dataSource
            .getRepository(Question)
            .createQueryBuilder('question')
            .select(
                'question.evaluacionId',
                'evaluacionId',
            )
            .addSelect(
                'COUNT(question.id)',
                'cantidadPreguntas',
            )
            .addSelect(
                'COALESCE(SUM(question.puntaje), 0)',
                'puntajeMaximo',
            )
            .where(
                'question.evaluacionId IN (:...evaluationIds)',
                { evaluationIds },
            )
            .groupBy('question.evaluacionId')
            .getRawMany<{
                evaluacionId: string;
                cantidadPreguntas: string;
                puntajeMaximo: string;
            }>();

        const summariesMap = new Map(
            summaries.map((summary) => [
                summary.evaluacionId,
                {
                    cantidadPreguntas: Number(
                        summary.cantidadPreguntas,
                    ),
                    puntajeMaximo: Number(
                        summary.puntajeMaximo,
                    ),
                },
            ]),
        );

        return evaluations.map((evaluation) => ({
            ...evaluation,
            ...(summariesMap.get(evaluation.id) ?? {
                cantidadPreguntas: 0,
                puntajeMaximo: 0,
            }),
        }));
    }

    async findOne(
        id: string,
    ): Promise<Evaluation | null> {
        return await this.evaluationsRepository.findOne({
            where: { id },
            relations: {
                modulo: {
                    curso: true,
                },
            },
        });
    }

    async getSummary(
        evaluationId: string,
        manager?: EntityManager,
    ): Promise<EvaluationSummary> {
        const repository = manager
            ? manager.getRepository(Question)
            : this.dataSource.getRepository(Question);

        const summary = await repository
            .createQueryBuilder('question')
            .select(
                'COUNT(question.id)',
                'cantidadPreguntas',
            )
            .addSelect(
                'COALESCE(SUM(question.puntaje), 0)',
                'puntajeMaximo',
            )
            .where(
                'question.evaluacionId = :evaluationId',
                { evaluationId },
            )
            .getRawOne<{
                cantidadPreguntas: string;
                puntajeMaximo: string;
            }>();

        return {
            cantidadPreguntas: Number(
                summary?.cantidadPreguntas ?? 0,
            ),
            puntajeMaximo: Number(
                summary?.puntajeMaximo ?? 0,
            ),
        };
    }

    async update(
        id: string,
        buildData: (
            evaluation: Evaluation,
        ) => Partial<Evaluation>,
    ): Promise<EvaluationWithSummary> {
        return await this.dataSource.transaction(
            async (manager) => {
                const evaluation =
                    await this.lockEvaluation(
                        manager,
                        id,
                    );

                await this.ensureNoAttempts(manager, id);

                if (evaluation.activo) {
                    throw new BadRequestException(
                        'No se puede modificar una evaluación publicada',
                    );
                }

                const data = buildData(evaluation);

                Object.assign(evaluation, data);

                const updatedEvaluation =
                    await manager.save(
                        Evaluation,
                        evaluation,
                    );

                const summary = await this.getSummary(
                    id,
                    manager,
                );

                return {
                    ...updatedEvaluation,
                    ...summary,
                };
            },
        );
    }

    async remove(id: string): Promise<void> {
        await this.dataSource.transaction(
            async (manager) => {
                const evaluation =
                    await this.lockEvaluation(
                        manager,
                        id,
                    );

                await this.ensureNoAttempts(manager, id);

                if (evaluation.activo) {
                    throw new BadRequestException(
                        'No se puede eliminar una evaluación publicada',
                    );
                }

                await manager.remove(
                    Evaluation,
                    evaluation,
                );
            },
        );
    }

    async publish(
        id: string,
        validateSchedule: (
            evaluation: Evaluation,
        ) => void,
    ): Promise<EvaluationWithSummary> {
        return await this.dataSource.transaction(
            async (manager) => {
                const evaluation =
                    await this.lockEvaluation(
                        manager,
                        id,
                    );

                await this.lockCourseForPublication(manager, evaluation);
                await this.ensureNoAttempts(manager, id);

                if (evaluation.activo) {
                    throw new BadRequestException(
                        'La evaluación ya se encuentra publicada',
                    );
                }

                validateSchedule(evaluation);

                const questions = await manager
                    .getRepository(Question)
                    .createQueryBuilder('question')
                    .leftJoinAndSelect(
                        'question.opciones',
                        'option',
                    )
                    .addSelect('option.esCorrecta')
                    .where(
                        'question.evaluacionId = :id',
                        { id },
                    )
                    .orderBy(
                        'question.orden',
                        'ASC',
                    )
                    .addOrderBy(
                        'option.orden',
                        'ASC',
                    )
                    .getMany();

                if (questions.length === 0) {
                    throw new BadRequestException(
                        'La evaluación debe contener al menos una pregunta',
                    );
                }

                for (const question of questions) {
                    if (
                        !Number.isFinite(
                            question.puntaje,
                        ) ||
                        question.puntaje <= 0
                    ) {
                        throw new BadRequestException(
                            `La pregunta ${question.orden} debe tener un puntaje mayor a cero`,
                        );
                    }

                    if (
                        question.opciones.length < 2
                    ) {
                        throw new BadRequestException(
                            `La pregunta ${question.orden} debe tener al menos dos opciones`,
                        );
                    }

                    const correctOptions =
                        question.opciones.filter(
                            (option) =>
                                option.esCorrecta === true,
                        );

                    if (
                        correctOptions.length !== 1
                    ) {
                        throw new BadRequestException(
                            `La pregunta ${question.orden} debe tener exactamente una respuesta correcta`,
                        );
                    }
                }

                const summary = await this.getSummary(
                    id,
                    manager,
                );

                if (summary.puntajeMaximo <= 0) {
                    throw new BadRequestException(
                        'El puntaje máximo de la evaluación debe ser mayor a cero',
                    );
                }

                // Volver a comprobar el horario antes
                // de guardar la publicación.
                validateSchedule(evaluation);

                evaluation.activo = true;

                const publishedEvaluation =
                    await manager.save(
                        Evaluation,
                        evaluation,
                    );

                return {
                    ...publishedEvaluation,
                    ...summary,
                };
            },
        );
    }

    async unpublish(id: string): Promise<EvaluationWithSummary> {
        return await this.dataSource.transaction(async (manager) => {
            const evaluation = await this.lockEvaluation(manager, id);
            await this.lockCourseForPublication(manager, evaluation);
                await this.ensureNoAttempts(manager, id);

            if (!evaluation.activo) {
                throw new BadRequestException(
                    'La evaluación ya se encuentra despublicada',
                );
            }

            evaluation.activo = false;
            const updated = await manager.save(Evaluation, evaluation);
            const summary = await this.getSummary(id, manager);
            return { ...updated, ...summary };
        });
    }

    private async lockCourseForPublication(
        manager: EntityManager,
        evaluation: Evaluation,
    ): Promise<void> {
        const modulo = await manager.findOne(CourseModule, {
            where: { id: evaluation.moduloId },
        });
        if (!modulo) throw new NotFoundException('Módulo educativo no encontrado');
        const course = await manager.findOne(Course, {
            where: { id: modulo.cursoId },
            lock: { mode: 'pessimistic_write' },
        });
        if (!course) throw new NotFoundException('Curso no encontrado');
    }

    private async ensureNoAttempts(
        manager: EntityManager,
        evaluationId: string,
    ): Promise<void> {
        const count = await manager.count(EvaluationAttempt, {
            where: { evaluacionId: evaluationId },
        });
        if (count > 0) {
            throw new BadRequestException(
                'No se puede modificar una evaluación con intentos registrados',
            );
        }
    }

    private async lockEvaluation(
        manager: EntityManager,
        id: string,
    ): Promise<Evaluation> {
        const evaluation = await manager.findOne(
            Evaluation,
            {
                where: { id },
                lock: {
                    mode: 'pessimistic_write',
                },
            },
        );

        if (!evaluation) {
            throw new NotFoundException(
                'Evaluación no encontrada',
            );
        }

        return evaluation;
    }
}