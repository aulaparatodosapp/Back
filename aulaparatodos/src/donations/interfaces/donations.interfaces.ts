import { Donation } from '../entities/donation.entity';

export interface CheckoutSessionResponse {
  donationId: string;
  sessionId: string;
  checkoutUrl: string | null;
}

export interface WebhookResponse {
  received: boolean;
  eventType: string;
}

export interface DonationsSummaryResponse {
  totalAmount: number;
  totalDonations: number;
}

export interface PaginatedDonationsResponse {
  data: Donation[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}
