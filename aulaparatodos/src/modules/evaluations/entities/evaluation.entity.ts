import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    OneToMany,
    JoinColumn,
    CreateDateColumn,
    UpdateDateColumn,
    Check,
} from 'typeorm';
import { CourseModule } from '../../modules/entities/course-module.entity';
import { Question } from './question.entity';
import { EvaluationAttempt } from './evaluation-attempt.entity';

@Entity('evaluations')
@Check(
    'CHK_evaluations_fechas',
    '"fechaFin" > "fechaInicio"',
)
@Check(
    'CHK_evaluations_duracion',
    '"duracionMinutos" > 0',
)
@Check(
    'CHK_evaluations_intentos',
    '"intentosMaximos" > 0',
)
@Check(
    'CHK_evaluations_porcentaje',
    '"porcentajeAprobacion" > 0 AND "porcentajeAprobacion" <= 100',
)
export class Evaluation {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ type: 'uuid' })
    moduloId!: string;

    @Column({
        type: 'varchar',
        length: 150,
    })
    titulo!: string;

    @Column({
        type: 'text',
        nullable: true,
    })
    descripcion!: string | null;

    @Column({
        type: 'timestamptz',
    })
    fechaInicio!: Date;

    @Column({
        type: 'timestamptz',
    })
    fechaFin!: Date;

    @Column({
        type: 'int',
    })
    duracionMinutos!: number;

    @Column({
        type: 'int',
    })
    intentosMaximos!: number;

    @Column({
        type: 'decimal',
        precision: 5,
        scale: 2,
        transformer: {
            to: (value: number): number => value,
            from: (value: string | number): number =>
                Number(value),
        },
    })
    porcentajeAprobacion!: number;

    @Column({
        type: 'boolean',
        default: false,
    })
    activo!: boolean;

    @CreateDateColumn({
        type: 'timestamptz',
    })
    createdAt!: Date;

    @UpdateDateColumn({
        type: 'timestamptz',
    })
    updatedAt!: Date;

    @ManyToOne(
        () => CourseModule,
        (modulo) => modulo.evaluaciones,
        {
            nullable: false,
            onDelete: 'RESTRICT',
        },
    )
    @JoinColumn({ name: 'moduloId' })
    modulo!: CourseModule;

    @OneToMany(
        () => Question,
        (question) => question.evaluacion,
    )
    preguntas!: Question[];

    @OneToMany(
        () => EvaluationAttempt,
        (attempt) => attempt.evaluacion,
    )
    intentos!: EvaluationAttempt[];
}