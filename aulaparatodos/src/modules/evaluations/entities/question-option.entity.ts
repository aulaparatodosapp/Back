import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    JoinColumn,
    Unique,
    Check,
    Index,
} from 'typeorm';
import { Question } from './question.entity';

@Entity('evaluation_question_options')
@Unique(
    'UQ_evaluation_question_options_pregunta_orden',
    ['preguntaId', 'orden'],
)
@Index(
    'UQ_evaluation_question_options_correcta',
    ['preguntaId'],
    {
        unique: true,
        where: '"esCorrecta" = true',
    },
)
@Check(
    'CHK_evaluation_question_options_orden',
    '"orden" > 0',
)
export class QuestionOption {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ type: 'uuid' })
    preguntaId!: string;

    @Column({ type: 'text' })
    texto!: string;

    @Column({
        type: 'boolean',
        default: false,
        select: false,
    })
    esCorrecta!: boolean;

    @Column({ type: 'int' })
    orden!: number;

    @ManyToOne(
        () => Question,
        (question) => question.opciones,
        {
            nullable: false,
            onDelete: 'CASCADE',
        },
    )
    @JoinColumn({ name: 'preguntaId' })
    pregunta!: Question;
}