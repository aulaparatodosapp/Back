import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import type {
  CourseNotificationData,
  CourseNotificationKind,
} from '../course-notifications.types';

@Entity('course_notification_deliveries')
@Unique('UQ_course_notification_event_user', ['eventKey', 'userId'])
@Index('IDX_course_notification_pending', ['status', 'nextAttemptAt'])
export class CourseNotificationDelivery {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 180 })
  eventKey!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 30 })
  kind!: CourseNotificationKind;

  @Column({ type: 'jsonb' })
  data!: CourseNotificationData;

  @Column({ type: 'varchar', length: 15, default: 'pending' })
  status!: 'pending' | 'sent' | 'failed' | 'canceled';

  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @Column({ type: 'timestamptz' })
  nextAttemptAt!: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  messageId!: string | null;
}
