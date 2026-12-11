import {
    Injectable,
    BadRequestException,
    NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    DataSource,
    EntityManager,
    Repository,
} from 'typeorm';
import { Evaluation } from './entities/evaluation.entity';
import { EvaluationAttempt } from './entities/evaluation-attempt.entity';
import { Question } from './entities/question.entity';
import { QuestionOption } from './entities/question-option.entity';
import {
    CreateQuestionDto,
    UpdateQuestionDto,
} from './dto/questions.dto';

@Injectable()
export class QuestionsRepository {
    constructor(
        @InjectRepository(Question)
        private readonly questionsRepository: Repository<Question>,
        private readonly dataSource: DataSource,
    ) {}

    async create(
        evaluationId: string,
        dto: CreateQuestionDto,
    ): Promise<Question> {
        return await this.dataSource.transaction(
            async (manager) => {
                await this.lockEvaluation(
                    manager,
                    evaluationId,
                );

                const questionRepository =
                    manager.getRepository(Question);

                const optionRepository =
                    manager.getRepository(QuestionOption);

                const total = await questionRepository.count({
                    where: {
                        evaluacionId: evaluationId,
                    },
                });

                if (dto.orden !== total + 1) {
                    throw new BadRequestException(
                        `La nueva pregunta debe ocupar la posición ${total + 1}`,
                    );
                }

                const question = questionRepository.create({
                    evaluacionId: evaluationId,
                    enunciado: dto.enunciado.trim(),
                    puntaje: dto.puntaje,
                    orden: dto.orden,
                });

                const savedQuestion =
                    await questionRepository.save(question);

                const options = dto.opciones.map(
                    (option) =>
                        optionRepository.create({
                            preguntaId: savedQuestion.id,
                            texto: option.texto.trim(),
                            esCorrecta: option.esCorrecta,
                            orden: option.orden,
                        }),
                );

                await optionRepository.save(options);

                return await this.findOneWithManager(
                    manager,
                    savedQuestion.id,
                );
            },
        );
    }

    async findByEvaluation(
        evaluationId: string,
        includeCorrectAnswers = false,
    ): Promise<Question[]> {
        const query = this.questionsRepository
            .createQueryBuilder('question')
            .leftJoinAndSelect(
                'question.opciones',
                'option',
            )
            .where(
                'question.evaluacionId = :evaluationId',
                { evaluationId },
            )
            .orderBy('question.orden', 'ASC')
            .addOrderBy('option.orden', 'ASC');

        if (includeCorrectAnswers) {
            query.addSelect('option.esCorrecta');
        }

        return await query.getMany();
    }

    async findOne(
        id: string,
        includeCorrectAnswers = false,
    ): Promise<Question | null> {
        const query = this.questionsRepository
            .createQueryBuilder('question')
            .leftJoinAndSelect(
                'question.opciones',
                'option',
            )
            .where('question.id = :id', { id })
            .orderBy('option.orden', 'ASC');

        if (includeCorrectAnswers) {
            query.addSelect('option.esCorrecta');
        }

        return await query.getOne();
    }

    async update(
        question: Question,
        dto: UpdateQuestionDto,
    ): Promise<Question> {
        return await this.dataSource.transaction(
            async (manager) => {
                await this.lockEvaluation(
                    manager,
                    question.evaluacionId,
                );

                const questionRepository =
                    manager.getRepository(Question);

                const optionRepository =
                    manager.getRepository(QuestionOption);

                const questions =
                    await questionRepository.find({
                        where: {
                            evaluacionId:
                                question.evaluacionId,
                        },
                        order: {
                            orden: 'ASC',
                        },
                    });

                const currentIndex = questions.findIndex(
                    (item) => item.id === question.id,
                );

                if (currentIndex === -1) {
                    throw new NotFoundException(
                        'Pregunta no encontrada',
                    );
                }

                const currentQuestion =
                    questions[currentIndex];

                const newOrder =
                    dto.orden ?? currentQuestion.orden;

                if (
                    newOrder < 1 ||
                    newOrder > questions.length
                ) {
                    throw new BadRequestException(
                        `El orden debe estar entre 1 y ${questions.length}`,
                    );
                }

                if (
                    newOrder !== currentQuestion.orden
                ) {
                    questions.splice(currentIndex, 1);

                    questions.splice(
                        newOrder - 1,
                        0,
                        currentQuestion,
                    );

                    await this.reorderQuestions(
                        manager,
                        questions,
                    );
                }

                if (dto.enunciado !== undefined) {
                    currentQuestion.enunciado =
                        dto.enunciado.trim();
                }

                if (dto.puntaje !== undefined) {
                    currentQuestion.puntaje = dto.puntaje;
                }

                await questionRepository.save(
                    currentQuestion,
                );

                if (dto.opciones !== undefined) {
                    await optionRepository.delete({
                        preguntaId: currentQuestion.id,
                    });

                    const options = dto.opciones.map(
                        (option) =>
                            optionRepository.create({
                                preguntaId:
                                    currentQuestion.id,
                                texto: option.texto.trim(),
                                esCorrecta:
                                    option.esCorrecta,
                                orden: option.orden,
                            }),
                    );

                    await optionRepository.save(options);
                }

                return await this.findOneWithManager(
                    manager,
                    currentQuestion.id,
                );
            },
        );
    }

    async remove(
        question: Question,
    ): Promise<void> {
        await this.dataSource.transaction(
            async (manager) => {
                await this.lockEvaluation(
                    manager,
                    question.evaluacionId,
                );

                const repository =
                    manager.getRepository(Question);

                const currentQuestion =
                    await repository.findOne({
                        where: {
                            id: question.id,
                        },
                    });

                if (!currentQuestion) {
                    throw new NotFoundException(
                        'Pregunta no encontrada',
                    );
                }

                await repository.remove(currentQuestion);

                const remainingQuestions =
                    await repository.find({
                        where: {
                            evaluacionId:
                                question.evaluacionId,
                        },
                        order: {
                            orden: 'ASC',
                        },
                    });

                await this.reorderQuestions(
                    manager,
                    remainingQuestions,
                );
            },
        );
    }

    private async lockEvaluation(
        manager: EntityManager,
        evaluationId: string,
    ): Promise<Evaluation> {
        const evaluation = await manager.findOne(
            Evaluation,
            {
                where: {
                    id: evaluationId,
                },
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

        const attempts = await manager.count(EvaluationAttempt, {
            where: { evaluacionId: evaluationId },
        });

        if (attempts > 0) {
            throw new BadRequestException(
                'No se pueden modificar las preguntas de una evaluación con intentos registrados',
            );
        }

        if (evaluation.activo) {
            throw new BadRequestException(
                'No se pueden modificar las preguntas de una evaluación publicada',
            );
        }

        return evaluation;
    }

    private async findOneWithManager(
        manager: EntityManager,
        questionId: string,
    ): Promise<Question> {
        const question = await manager
            .getRepository(Question)
            .createQueryBuilder('question')
            .leftJoinAndSelect(
                'question.opciones',
                'option',
            )
            .addSelect('option.esCorrecta')
            .where('question.id = :questionId', {
                questionId,
            })
            .orderBy('option.orden', 'ASC')
            .getOne();

        if (!question) {
            throw new NotFoundException(
                'Pregunta no encontrada',
            );
        }

        return question;
    }

    private async reorderQuestions(
        manager: EntityManager,
        questions: Question[],
    ): Promise<void> {
        if (questions.length === 0) {
            return;
        }

        const repository =
            manager.getRepository(Question);

        const maxOrder = Math.max(
            ...questions.map((item) => item.orden),
            questions.length,
        );

        for (let i = 0; i < questions.length; i++) {
            await repository.update(
                questions[i].id,
                {
                    orden: maxOrder + i + 1,
                },
            );
        }

        for (let i = 0; i < questions.length; i++) {
            questions[i].orden = i + 1;

            await repository.update(
                questions[i].id,
                {
                    orden: questions[i].orden,
                },
            );
        }
    }
}