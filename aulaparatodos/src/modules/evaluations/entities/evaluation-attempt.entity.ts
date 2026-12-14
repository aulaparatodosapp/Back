import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    OneToMany,
    JoinColumn,
    CreateDateColumn,
    UpdateDateColumn,
    Unique,
    Check,
    Index,
} from 'typeorm';
import { Evaluation } from './evaluation.entity';
import { StudentAnswer } from './student-answer.entity';
import { CourseEnrollment } from '../../../course-enrollments/entities/course-enrollment.entity';
import { EvaluationAttemptStatus } from '../enums/evaluation-attempt-status.enum';

@Entity('evaluation_attempts')
@Unique(
    'UQ_evaluation_attempts_evaluacion_inscripcion_numero',
    ['evaluacionId', 'inscripcionId', 'numeroIntento'],
)
@Index(
    'UQ_evaluation_attempts_en_progreso',
    ['evaluacionId', 'inscripcionId'],
    {
        unique: true,
        where: `"estado" = 'in_progress'`,
    },
)
@Check(
    'CHK_evaluation_attempts_numero',
    '"numeroIntento" > 0',
)
@Check(
    'CHK_evaluation_attempts_fechas',
    '"fechaLimite" > "fechaInicio"',
)
@Check(
    'CHK_evaluation_attempts_fecha_fin',
    '"fechaFin" IS NULL OR "fechaFin" >= "fechaInicio"',
)
@Check(
    'CHK_evaluation_attempts_puntaje_maximo',
    '"puntajeMaximo" > 0',
)
@Check(
    'CHK_evaluation_attempts_puntaje_obtenido',
    '"puntajeObtenido" IS NULL OR ("puntajeObtenido" >= 0 AND "puntajeObtenido" <= "puntajeMaximo")',
)
@Check(
    'CHK_evaluation_attempts_calificacion',
    '"calificacion" IS NULL OR ("calificacion" >= 0 AND "calificacion" <= 100)',
)
@Check(
    'CHK_evaluation_attempts_porcentaje_aprobacion',
    '"porcentajeAprobacion" > 0 AND "porcentajeAprobacion" <= 100',
)
@Check(
    'CHK_evaluation_attempts_resultado_estado',
    `(
        "estado" = 'in_progress'
        AND "fechaFin" IS NULL
        AND "puntajeObtenido" IS NULL
        AND "calificacion" IS NULL
        AND "aprobado" IS NULL
    ) OR (
        "estado" IN ('completed', 'expired')
        AND "fechaFin" IS NOT NULL
        AND "puntajeObtenido" IS NOT NULL
        AND "calificacion" IS NOT NULL
        AND "aprobado" IS NOT NULL
    )`,
)
export class EvaluationAttempt {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ type: 'uuid' })
    evaluacionId!: string;

    @Column({ type: 'uuid' })
    inscripcionId!: string;

    @Column({ type: 'int' })
    numeroIntento!: number;

    @Column({ type: 'timestamptz' })
    fechaInicio!: Date;

    @Column({ type: 'timestamptz' })
    fechaLimite!: Date;

    @Column({
        type: 'timestamptz',
        nullable: true,
    })
    fechaFin!: Date | null;

    @Column({
        type: 'enum',
        enum: EvaluationAttemptStatus,
        default: EvaluationAttemptStatus.EN_PROGRESO,
    })
    estado!: EvaluationAttemptStatus;

    @Column({
        type: 'decimal',
        precision: 14,
        scale: 2,
        nullable: true,
        transformer: {
            to: (value: number | null) => value,
            from: (value: string | number | null) =>
                value === null ? null : Number(value),
        },
    })
    puntajeObtenido!: number | null;

    @Column({
        type: 'decimal',
        precision: 14,
        scale: 2,
        transformer: {
            to: (value: number) => value,
            from: (value: string | number) =>
                Number(value),
        },
    })
    puntajeMaximo!: number;

    @Column({
        type: 'decimal',
        precision: 5,
        scale: 2,
        transformer: {
            to: (value: number) => value,
            from: (value: string | number) =>
                Number(value),
        },
    })
    porcentajeAprobacion!: number;

    @Column({
        type: 'decimal',
        precision: 5,
        scale: 2,
        nullable: true,
        transformer: {
            to: (value: number | null) => value,
            from: (value: string | number | null) =>
                value === null ? null : Number(value),
        },
    })
    calificacion!: number | null;

    @Column({
        type: 'boolean',
        nullable: true,
    })
    aprobado!: boolean | null;

    @CreateDateColumn({
        type: 'timestamptz',
    })
    createdAt!: Date;

    @UpdateDateColumn({
        type: 'timestamptz',
    })
    updatedAt!: Date;

    @ManyToOne(
        () => Evaluation,
        (evaluation) => evaluation.intentos,
        {
            nullable: false,
            onDelete: 'RESTRICT',
        },
    )
    @JoinColumn({ name: 'evaluacionId' })
    evaluacion!: Evaluation;

    @ManyToOne(
        () => CourseEnrollment,
        {
            nullable: false,
            onDelete: 'RESTRICT',
        },
    )
    @JoinColumn({ name: 'inscripcionId' })
    inscripcion!: CourseEnrollment;

    @OneToMany(
        () => StudentAnswer,
        (answer) => answer.intento,
    )
    respuestas!: StudentAnswer[];
}