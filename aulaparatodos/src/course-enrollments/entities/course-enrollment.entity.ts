
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/user.entity';
import { Course } from '../../modules/courses/entities/course.entity';
import { ModuleAccess } from './module-access.entity';

export enum EnrollmentStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  CANCELED = 'canceled',
}

export enum CourseApprovalStatus {
  IN_PROGRESS = 'in_progress',
  APPROVED = 'approved',
  FAILED = 'failed',
}

@Entity('course_enrollments')
@Unique('UQ_course_enrollments_user_course', ['userId', 'courseId'])
export class CourseEnrollment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid' })
  courseId!: string;

  @Column({
    type: 'enum',
    enum: EnrollmentStatus,
    default: EnrollmentStatus.PENDING,
  })
  status!: EnrollmentStatus;

  @Column({
    type: 'enum',
    enum: CourseApprovalStatus,
    default: CourseApprovalStatus.IN_PROGRESS,
  })
  courseStatus!: CourseApprovalStatus;

  @Column({ type: 'decimal', precision: 5, scale: 2, nullable: true })
  finalScore!: number | null;

  @Column({ type: 'varchar', length: 64, unique: true, nullable: true })
  certificateCode!: string | null;

  @CreateDateColumn({ type: 'timestamp' })
  enrolledAt!: Date;

  @Column({ type: 'timestamp', nullable: true })
  approvedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  certificateGeneratedAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  canceledAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  canceledBy!: string | null;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt!: Date;

  @ManyToOne(() => User, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @ManyToOne(() => Course, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'courseId' })
  course!: Course;

  @OneToMany(() => ModuleAccess, (access) => access.enrollment, {
    cascade: true,
  })
  moduleAccesses!: ModuleAccess[];
}

