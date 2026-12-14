import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Unique,
  Index,
} from 'typeorm';
import { CourseEnrollment } from '../../../course-enrollments/entities/course-enrollment.entity';
import { Lesson } from '../../lessons/entities/lesson.entity';

@Entity('lesson_progress')
@Unique('UQ_lesson_progress_inscripcion_lesson', [
  'inscripcionId',
  'lessonId',
])
@Index('IDX_lesson_progress_lesson', ['lessonId'])
export class LessonProgress {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  inscripcionId!: string;

  @Column({ type: 'uuid' })
  lessonId!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  fechaCompletada!: Date;

  @ManyToOne(() => CourseEnrollment, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'inscripcionId' })
  inscripcion!: CourseEnrollment;

  @ManyToOne(() => Lesson, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'lessonId' })
  lesson!: Lesson;
}