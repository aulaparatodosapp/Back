import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    JoinColumn,
    CreateDateColumn,
    UpdateDateColumn,
    Unique,
    Check,
} from 'typeorm';
import { EvaluationAttempt } from './evaluation-attempt.entity';
import { Question } from './question.entity';
import { QuestionOption } from './question-option.entity';

@Entity('evaluation_student_answers')
@Unique(
    'UQ_evaluation_student_answers_intento_pregunta',
    ['intentoId', 'preguntaId'],
)
@Check(
    'CHK_evaluation_student_answers_puntaje',
    '"puntajeObtenido" IS NULL OR "puntajeObtenido" >= 0',
)
@Check(
    'CHK_evaluation_student_answers_correccion',
    `(
        "esCorrecta" IS NULL
        AND "puntajeObtenido" IS NULL
    ) OR (
        "esCorrecta" IS NOT NULL
        AND "puntajeObtenido" IS NOT NULL
        AND (
            ("esCorrecta" = true AND "puntajeObtenido" > 0)
            OR
            ("esCorrecta" = false AND "puntajeObtenido" = 0)
        )
    )`,
)
export class StudentAnswer {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ type: 'uuid' })
    intentoId!: string;

    @Column({ type: 'uuid' })
    preguntaId!: string;

    @Column({ type: 'uuid' })
    opcionId!: string;

    @Column({
        type: 'boolean',
        nullable: true,
        select: false,
    })
    esCorrecta!: boolean | null;

    @Column({
        type: 'decimal',
        precision: 8,
        scale: 2,
        nullable: true,
        select: false,
        transformer: {
            to: (value: number | null) => value,
            from: (value: string | number | null) =>
                value === null ? null : Number(value),
        },
    })
    puntajeObtenido!: number | null;

    @CreateDateColumn({
        type: 'timestamptz',
    })
    createdAt!: Date;

    @UpdateDateColumn({
        type: 'timestamptz',
    })
    updatedAt!: Date;

    @ManyToOne(
        () => EvaluationAttempt,
        (attempt) => attempt.respuestas,
        {
            nullable: false,
            onDelete: 'CASCADE',
        },
    )
    @JoinColumn({ name: 'intentoId' })
    intento!: EvaluationAttempt;

    @ManyToOne(
        () => Question,
        {
            nullable: false,
            onDelete: 'RESTRICT',
        },
    )
    @JoinColumn({ name: 'preguntaId' })
    pregunta!: Question;

    @ManyToOne(
        () => QuestionOption,
        {
            nullable: false,
            onDelete: 'RESTRICT',
        },
    )
    @JoinColumn({ name: 'opcionId' })
    opcion!: QuestionOption;
}