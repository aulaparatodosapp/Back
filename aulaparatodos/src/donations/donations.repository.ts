import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import Stripe from 'stripe';
import { FindOptionsWhere, Repository } from 'typeorm';
import { NotificationsEmailService } from '../notifications-email/notifications-email.service';
import { CreateDonationDto } from './dto/create-donation.dto';
import { Donation, DonationStatus } from './entities/donation.entity';
import {
  CheckoutSessionResponse,
  DonationsSummaryResponse,
  PaginatedDonationsResponse,
  WebhookResponse,
} from './interfaces/donations.interfaces';

@Injectable()
export class DonationsRepository {
  private readonly logger = new Logger(DonationsRepository.name);
  private stripe: Stripe | null = null;

  constructor(
    @InjectRepository(Donation)
    private readonly donationRepository: Repository<Donation>,
    private readonly configService: ConfigService,
    private readonly notificationsEmailService: NotificationsEmailService,
  ) {}

  private getStripeClient(): Stripe {
    if (this.stripe) {
      return this.stripe;
    }

    const secretKey: string | undefined =
      this.configService.get('STRIPE_SECRET_KEY');

    if (!secretKey) {
      throw new InternalServerErrorException(
        'Falta configurar STRIPE_SECRET_KEY en las variables de entorno.',
      );
    }

    this.stripe = new Stripe(secretKey);
    return this.stripe;
  }

  async createCheckoutSession(
    createDonationDto: CreateDonationDto,
  ): Promise<CheckoutSessionResponse> {
    const stripe = this.getStripeClient();
    const defaultCurrency: string =
      this.configService.get('STRIPE_CURRENCY') || 'usd';
    const currency = (
      createDonationDto.currency || defaultCurrency
    ).toLowerCase();
    const frontendUrl: string =
      this.configService.get('FRONTEND_URL') || 'http://localhost:3000';

    const donation = this.donationRepository.create({
      amount: createDonationDto.amount,
      currency,
      status: DonationStatus.PENDING,
      userId: createDonationDto.userId ?? null,
      donorName: createDonationDto.donorName ?? null,
      donorEmail: createDonationDto.donorEmail ?? null,
      message: createDonationDto.message ?? null,
      donatedAt: null,
    });

    const savedDonation = await this.donationRepository.save(donation);

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: createDonationDto.donorEmail,
      line_items: [
        {
          price_data: {
            currency,
            unit_amount: Math.round(createDonationDto.amount * 100),
            product_data: {
              name: 'Donación Aula Para Todos',
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        donationId: savedDonation.id,
        userId: createDonationDto.userId ?? '',
      },
      success_url: `${frontendUrl}/donations/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${frontendUrl}/donations/cancel`,
    });

    savedDonation.stripeSessionId = session.id;
    await this.donationRepository.save(savedDonation);

    return {
      donationId: savedDonation.id,
      sessionId: session.id,
      checkoutUrl: session.url,
    };
  }

  async handleWebhook(
    signature: string,
    rawBody: Buffer | undefined,
  ): Promise<WebhookResponse> {
    const stripe = this.getStripeClient();
    const webhookSecret: string | undefined = this.configService.get(
      'STRIPE_WEBHOOK_SECRET',
    );

    if (!webhookSecret) {
      throw new InternalServerErrorException(
        'Falta configurar STRIPE_WEBHOOK_SECRET en las variables de entorno.',
      );
    }

    if (!signature || !rawBody) {
      throw new BadRequestException(
        'Falta la firma stripe-signature o el rawBody del webhook.',
      );
    }

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch (error) {
      this.logger.error(
        `Firma de webhook inválida: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new BadRequestException('Firma de webhook de Stripe inválida.');
    }

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        await this.markCheckoutCompleted(stripe, session);
        break;
      }
      case 'checkout.session.expired': {
        const session = event.data.object as Stripe.Checkout.Session;
        await this.updateStatusBySessionId(
          session.id,
          DonationStatus.CANCELED,
        );
        break;
      }
      case 'payment_intent.payment_failed': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        await this.updateStatusByPaymentIntentId(
          paymentIntent.id,
          DonationStatus.FAILED,
        );
        break;
      }
      case 'charge.refunded': {
        const charge = event.data.object as Stripe.Charge;
        const paymentIntentId =
          typeof charge.payment_intent === 'string'
            ? charge.payment_intent
            : charge.payment_intent?.id;
        if (paymentIntentId) {
          await this.updateStatusByPaymentIntentId(
            paymentIntentId,
            DonationStatus.REFUNDED,
          );
        }
        break;
      }
      default:
        this.logger.log(`Evento Stripe no manejado: ${event.type}`);
    }

    return {
      received: true,
      eventType: event.type,
    };
  }

  private async markCheckoutCompleted(
    stripe: Stripe,
    session: Stripe.Checkout.Session,
  ): Promise<void> {
    let donation = await this.donationRepository.findOne({
      where: { stripeSessionId: session.id },
    });

    if (!donation && session.metadata?.donationId) {
      donation = await this.donationRepository.findOne({
        where: { id: session.metadata.donationId },
      });
    }

    if (!donation) {
      this.logger.warn(
        `No se encontró la donación para la sesión de Stripe ${session.id}`,
      );
      return;
    }

    if (donation.status === DonationStatus.SUCCEEDED) {
      this.logger.log(
        `Donación ${donation.id} ya había sido confirmada previamente. Se omite reprocesamiento.`,
      );
      return;
    }

    const paymentIntentId =
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : (session.payment_intent?.id ?? null);

    const customerId =
      typeof session.customer === 'string'
        ? session.customer
        : (session.customer?.id ?? null);

    let receiptUrl: string | null = donation.receiptUrl;
    if (paymentIntentId) {
      const paymentIntent = await stripe.paymentIntents.retrieve(
        paymentIntentId,
        { expand: ['latest_charge'] },
      );
      const latestCharge = paymentIntent.latest_charge;
      if (latestCharge && typeof latestCharge !== 'string') {
        receiptUrl = latestCharge.receipt_url ?? receiptUrl;
      }
    }

    donation.status = DonationStatus.SUCCEEDED;
    donation.stripeSessionId = session.id;
    donation.stripePaymentIntentId = paymentIntentId;
    donation.stripeCustomerId = customerId;
    donation.donorEmail =
      session.customer_details?.email || donation.donorEmail;
    donation.donorName = session.customer_details?.name || donation.donorName;
    donation.receiptUrl = receiptUrl;
    donation.donatedAt = new Date();

    await this.donationRepository.save(donation);
    this.logger.log(
      `Donación ${donation.id} confirmada vía webhook de Stripe.`,
    );

    if (donation.donorEmail) {
      void this.notificationsEmailService.sendDonationReceipt(
        donation.donorEmail,
        {
          donorName: donation.donorName ?? undefined,
          amount: Number(donation.amount),
          dateDonor: donation.donatedAt ?? undefined,
          paymentId: donation.stripePaymentIntentId || donation.id,
          receiptUrl: donation.receiptUrl ?? undefined,
        },
      );
    }
  }

  private async updateStatusBySessionId(
    sessionId: string,
    status: DonationStatus,
  ): Promise<void> {
    const donation = await this.donationRepository.findOne({
      where: { stripeSessionId: sessionId },
    });
    if (!donation) {
      return;
    }
    donation.status = status;
    await this.donationRepository.save(donation);
  }

  private async updateStatusByPaymentIntentId(
    paymentIntentId: string,
    status: DonationStatus,
  ): Promise<void> {
    const donation = await this.donationRepository.findOne({
      where: { stripePaymentIntentId: paymentIntentId },
    });
    if (!donation) {
      return;
    }
    donation.status = status;
    await this.donationRepository.save(donation);
  }

  async findAll(
    status?: DonationStatus,
    userId?: string,
    page?: number,
    limit?: number,
  ): Promise<PaginatedDonationsResponse> {
    if (status && !Object.values(DonationStatus).includes(status)) {
      throw new BadRequestException(
        `Estado inválido. Valores permitidos: ${Object.values(DonationStatus).join(', ')}`,
      );
    }

    const safePage =
      page !== undefined && Number.isInteger(page) && page > 0 ? page : 1;
    const safeLimit =
      limit !== undefined && Number.isInteger(limit) && limit > 0
        ? Math.min(limit, 100)
        : 10;

    const where: FindOptionsWhere<Donation> = {};
    if (status) {
      where.status = status;
    }
    if (userId) {
      where.userId = userId;
    }

    const [data, total] = await this.donationRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    });

    return {
      data,
      meta: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit),
      },
    };
  }

  async getSummary(): Promise<DonationsSummaryResponse> {
    const result: { totalAmount: string; totalDonations: string } | undefined =
      await this.donationRepository
        .createQueryBuilder('donation')
        .select('COALESCE(SUM(donation.amount), 0)', 'totalAmount')
        .addSelect('COUNT(donation.id)', 'totalDonations')
        .where('donation.status = :status', {
          status: DonationStatus.SUCCEEDED,
        })
        .getRawOne();

    return {
      totalAmount: Number(result?.totalAmount ?? 0),
      totalDonations: Number(result?.totalDonations ?? 0),
    };
  }

  async findBySessionId(sessionId: string, userId: string): Promise<Donation> {
    const donation = await this.donationRepository.findOne({
      where: { stripeSessionId: sessionId, userId },
    });
    if (!donation) {
      throw new NotFoundException(
        `Donación para la sesión ${sessionId} no encontrada.`,
      );
    }
    return donation;
  }

  async findOne(id: string): Promise<Donation> {
    const donation = await this.donationRepository.findOne({ where: { id } });
    if (!donation) {
      throw new NotFoundException(`Donación con id ${id} no encontrada.`);
    }
    return donation;
  }
}
