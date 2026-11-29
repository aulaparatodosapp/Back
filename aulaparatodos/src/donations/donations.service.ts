import { Injectable } from '@nestjs/common';
import { CreateDonationDto } from './dto/create-donation.dto';
import { Donation } from './entities/donation.entity';
import {
  DonationsRepository,
  DonationsSummaryResponse,
} from './donations.repository';

@Injectable()
export class DonationsService {
  constructor(private readonly donationsRepository: DonationsRepository) {}

  create(createDonationDto: CreateDonationDto): Promise<Donation> {
    return this.donationsRepository.create(createDonationDto);
  }

  findAll(userId?: string): Promise<Donation[]> {
    return this.donationsRepository.findAll(userId);
  }

  getSummary(): Promise<DonationsSummaryResponse> {
    return this.donationsRepository.getSummary();
  }

  findOne(id: string): Promise<Donation> {
    return this.donationsRepository.findOne(id);
  }
}
