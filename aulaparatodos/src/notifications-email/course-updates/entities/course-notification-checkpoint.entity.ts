import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import type { NotificationCheckpointData } from '../course-notifications.types';

@Entity('course_notification_checkpoints')
export class CourseNotificationCheckpoint {
  @PrimaryColumn({ type: 'varchar', length: 40 })
  id!: string;

  @Column({ type: 'jsonb' })
  data!: NotificationCheckpointData;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
