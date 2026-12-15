import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../../users/user.entity';
import { ForumThread } from './forum-thread.entity';

@Entity('forum_replies')
@Index('IDX_forum_replies_thread', ['threadId'])
export class ForumReply {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  threadId!: string;

  @Column({ type: 'uuid' })
  authorId!: string;

  @Column({ type: 'text' })
  body!: string;

  // Respuesta oficial marcada por un administrador (una por hilo)
  @Column({ type: 'boolean', default: false })
  official!: boolean;

  @Column({ type: 'boolean', default: false })
  hidden!: boolean;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt!: Date;

  @ManyToOne(() => ForumThread, (thread) => thread.replies, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'threadId' })
  thread!: ForumThread;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'authorId' })
  author!: User;
}
