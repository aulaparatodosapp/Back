import { Injectable } from '@nestjs/common';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { Payment, PaymentStatus } from './entities/payment.entity';
import {
  CheckoutSessionResponse,
  PaymentsRepository,
  WebhookResponse,
} from './payments.repository';

@Injectable()
export class PaymentsService {
  constructor(private readonly paymentsRepository: PaymentsRepository) {}

  createCheckoutSession(
    createPaymentDto: CreatePaymentDto,
  ): Promise<CheckoutSessionResponse> {
    return this.paymentsRepository.createCheckoutSession(createPaymentDto);
  }

  handleWebhook(
    signature: string,
    rawBody: Buffer | undefined,
  ): Promise<WebhookResponse> {
    return this.paymentsRepository.handleWebhook(signature, rawBody);
  }

  findAll(status?: PaymentStatus, userId?: string): Promise<Payment[]> {
    return this.paymentsRepository.findAll(status, userId);
  }

  findOne(id: string): Promise<Payment> {
    return this.paymentsRepository.findOne(id);
  }

  findBySessionId(sessionId: string): Promise<Payment> {
    return this.paymentsRepository.findBySessionId(sessionId);
  }
}
