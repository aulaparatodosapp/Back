import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/user.entity';
import { Donation } from './entities/donation.entity';
import { PremiumAccessService } from './premium-access.service';

@Module({
  imports: [TypeOrmModule.forFeature([Donation, User])],
  providers: [PremiumAccessService],
  exports: [PremiumAccessService],
})
export class PremiumAccessModule {}
