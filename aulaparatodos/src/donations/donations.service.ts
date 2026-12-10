import { Injectable } from '@nestjs/common';
import { CreateDonationDto } from './dto/create-donation.dto';
import { Donation, DonationStatus } from './entities/donation.entity';
import { DonationsRepository } from './donations.repository';
import {
  CheckoutSessionResponse,
  DonationsSummaryResponse,
  PaginatedDonationsResponse,
  WebhookResponse,
} from './interfaces/donations.interfaces';

@Injectable()
export class DonationsService {
  constructor(private readonly donationsRepository: DonationsRepository) {}

  createCheckoutSession(
    createDonationDto: CreateDonationDto,
  ): Promise<CheckoutSessionResponse> {
    return this.donationsRepository.createCheckoutSession(createDonationDto);
  }

  handleWebhook(
    signature: string,
    rawBody: Buffer | undefined,
  ): Promise<WebhookResponse> {
    return this.donationsRepository.handleWebhook(signature, rawBody);
  }

  findAll(
    status?: DonationStatus,
    userId?: string,
    page?: number,
    limit?: number,
  ): Promise<PaginatedDonationsResponse> {
    return this.donationsRepository.findAll(status, userId, page, limit);
  }

  getSummary(): Promise<DonationsSummaryResponse> {
    return this.donationsRepository.getSummary();
  }

  findBySessionId(sessionId: string, userId: string): Promise<Donation> {
    return this.donationsRepository.findBySessionId(sessionId, userId);
  }

  findOne(id: string): Promise<Donation> {
    return this.donationsRepository.findOne(id);
  }
}
