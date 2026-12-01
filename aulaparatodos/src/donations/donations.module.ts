import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { NotificationsEmailModule } from '../notifications-email/notifications-email.module';
import { DonationsService } from './donations.service';
import { DonationsController } from './donations.controller';
import { DonationsRepository } from './donations.repository';
import { Donation } from './entities/donation.entity';

@Module({
  imports: [
    AuthModule,
    NotificationsEmailModule,
    TypeOrmModule.forFeature([Donation]),
  ],
  controllers: [DonationsController],
  providers: [DonationsService, DonationsRepository],
  exports: [DonationsService],
})
export class DonationsModule {}
