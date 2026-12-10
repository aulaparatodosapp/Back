import { Module } from '@nestjs/common';
import { NotificationsEmailService } from './notifications-email.service';

@Module({
  providers: [NotificationsEmailService],
  exports: [NotificationsEmailService],
})
export class NotificationsEmailModule {}
