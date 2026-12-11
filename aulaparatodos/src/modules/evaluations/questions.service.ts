import {
    Injectable,
    BadRequestException,
    NotFoundException,
} from '@nestjs/common';
import { QuestionsRepository } from './questions.repository';
import { EvaluationsService } from './evaluations.service';
import { Question } from './entities/question.entity';
import {
    CreateQuestionDto,
    UpdateQuestionDto,
    CreateQuestionOptionDto,
} from './dto/questions.dto';

@Injectable()
export class QuestionsService {
    constructor(
        private readonly questionsRepository: QuestionsRepository,
        private readonly evaluationsService: EvaluationsService,
    ) {}

    async create(
        evaluationId: string,
        dto: CreateQuestionDto,
    ): Promise<Question> {
        await this.ensureEditableEvaluation(
            evaluationId,
        );

        this.validateOptions(dto.opciones);

        return await this.questionsRepository.create(
            evaluationId,
            dto,
        );
    }

    async findByEvaluationAdmin(
        evaluationId: string,
    ): Promise<Question[]> {
        await this.evaluationsService.findOneAdmin(
            evaluationId,
        );

        return await this.questionsRepository
            .findByEvaluation(
                evaluationId,
                true,
            );
    }

    async findOneAdmin(
        id: string,
    ): Promise<Question> {
        const question =
            await this.questionsRepository.findOne(
                id,
                true,
            );

        if (!question) {
            throw new NotFoundException(
                'Pregunta no encontrada',
            );
        }

        return question;
    }

    async update(
        id: string,
        dto: UpdateQuestionDto,
    ): Promise<Question> {
        const question = await this.findOneAdmin(id);

        await this.ensureEditableEvaluation(
            question.evaluacionId,
        );

        if (dto.opciones !== undefined) {
            this.validateOptions(dto.opciones);
        }

        return await this.questionsRepository.update(
            question,
            dto,
        );
    }

    async remove(
        id: string,
    ): Promise<{ id: string }> {
        const question = await this.findOneAdmin(id);

        await this.ensureEditableEvaluation(
            question.evaluacionId,
        );

        await this.questionsRepository.remove(question);

        return { id };
    }

    private async ensureEditableEvaluation(
        evaluationId: string,
    ): Promise<void> {
        const evaluation =
            await this.evaluationsService.findOneAdmin(
                evaluationId,
            );

        if (evaluation.activo) {
            throw new BadRequestException(
                'No se pueden modificar las preguntas de una evaluación publicada',
            );
        }
    }

    private validateOptions(
        options: CreateQuestionOptionDto[],
    ): void {
        if (options.length < 2) {
            throw new BadRequestException(
                'La pregunta debe tener al menos dos opciones',
            );
        }

        const correctOptions = options.filter(
            (option) => option.esCorrecta,
        );

        if (correctOptions.length !== 1) {
            throw new BadRequestException(
                'La pregunta debe tener exactamente una opción correcta',
            );
        }

        const normalizedTexts = options.map(
            (option) =>
                option.texto.trim().toLowerCase(),
        );

        const uniqueTexts = new Set(normalizedTexts);

        if (uniqueTexts.size !== options.length) {
            throw new BadRequestException(
                'Las opciones de respuesta no pueden estar repetidas',
            );
        }

        const orders = options
            .map((option) => option.orden)
            .sort((a, b) => a - b);

        const consecutiveOrders = orders.every(
            (order, index) => order === index + 1,
        );

        if (!consecutiveOrders) {
            throw new BadRequestException(
                'Las opciones deben tener un orden consecutivo comenzando desde 1',
            );
        }
    }
}