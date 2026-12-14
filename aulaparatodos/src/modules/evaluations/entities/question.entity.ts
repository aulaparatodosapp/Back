import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    OneToMany,
    JoinColumn,
    Unique,
    Check,
} from 'typeorm';
import { Evaluation } from './evaluation.entity';
import { QuestionOption } from './question-option.entity';

@Entity('evaluation_questions')
@Unique(
    'UQ_evaluation_questions_evaluacion_orden',
    ['evaluacionId', 'orden'],
)
@Check(
    'CHK_evaluation_questions_puntaje',
    '"puntaje" > 0',
)
@Check(
    'CHK_evaluation_questions_orden',
    '"orden" > 0',
)
export class Question {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ type: 'uuid' })
    evaluacionId!: string;

    @Column({ type: 'text' })
    enunciado!: string;

    @Column({
        type: 'decimal',
        precision: 8,
        scale: 2,
        transformer: {
            to: (value: number): number => value,
            from: (value: string | number): number =>
                Number(value),
        },
    })
    puntaje!: number;

    @Column({ type: 'int' })
    orden!: number;

    @ManyToOne(
        () => Evaluation,
        (evaluation) => evaluation.preguntas,
        {
            nullable: false,
            onDelete: 'CASCADE',
        },
    )
    @JoinColumn({ name: 'evaluacionId' })
    evaluacion!: Evaluation;

    @OneToMany(
        () => QuestionOption,
        (option) => option.pregunta,
    )
    opciones!: QuestionOption[];
}