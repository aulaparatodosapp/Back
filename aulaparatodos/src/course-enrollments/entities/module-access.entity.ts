import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/user.entity';
import { CourseModule } from '../../modules/modules/entities/course-module.entity';
import { CourseEnrollment } from './course-enrollment.entity';

export enum ModuleAccessStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

@Entity('module_accesses')
@Unique('UQ_module_accesses_user_module', ['userId', 'moduleId'])
export class ModuleAccess {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  enrollmentId!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'uuid' })
  moduleId!: string;

  @Column({
    type: 'enum',
    enum: ModuleAccessStatus,
    default: ModuleAccessStatus.PENDING,
  })
  status!: ModuleAccessStatus;

  @Column({ type: 'uuid', nullable: true })
  grantedBy!: string | null;

  @Column({ type: 'timestamp', nullable: true })
  grantedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt!: Date;

  @ManyToOne(() => CourseEnrollment, (enrollment) => enrollment.moduleAccesses, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'enrollmentId' })
  enrollment!: CourseEnrollment;

  @ManyToOne(() => User, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @ManyToOne(() => CourseModule, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'moduleId' })
  module!: CourseModule;
}
