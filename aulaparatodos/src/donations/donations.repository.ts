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
      // Con medios de pago diferidos la sesión se completa antes de cobrar:
      // markCheckoutPaid solo confirma cuando payment_status es "paid"
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        await this.markCheckoutPaid(stripe, event.data.object);
        break;
      }
      case 'checkout.session.async_payment_failed': {
        await this.closePendingBySessionId(
          event.data.object.id,
          DonationStatus.FAILED,
        );
        break;
      }
      case 'checkout.session.expired': {
        await this.closePendingBySessionId(
          event.data.object.id,
          DonationStatus.CANCELED,
        );
        break;
      }
      case 'charge.refunded': {
        // "refunded" solo es true si se devolvió el total: un parcial no quita nada
        const charge = event.data.object;
        if (charge.refunded) {
          await this.revoke(stripe, this.getId(charge.payment_intent));
        }
        break;
      }
      case 'charge.dispute.closed': {
        const dispute = event.data.object;
        if (dispute.status === 'lost') {
          await this.revoke(stripe, this.getId(dispute.payment_intent));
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

  private getId(value: string | { id: string } | null): string | null {
    return typeof value === 'string' ? value : (value?.id ?? null);
  }

  private async findBySession(
    session: Stripe.Checkout.Session,
  ): Promise<Donation | null> {
    const donation = await this.donationRepository.findOne({
      where: { stripeSessionId: session.id },
    });

    if (donation || !session.metadata?.donationId) return donation;

    return await this.donationRepository.findOne({
      where: { id: session.metadata.donationId },
    });
  }

  /**
   * Único camino a "succeeded", y solo desde "pending": un evento repetido o
   * fuera de orden nunca revive una donación reembolsada, fallida o cancelada.
   */
  private async markCheckoutPaid(
    stripe: Stripe,
    session: Stripe.Checkout.Session,
  ): Promise<void> {
    if (session.payment_status !== 'paid') {
      this.logger.log(
        `Sesión ${session.id} completada sin pago acreditado todavía`,
      );
      return;
    }

    const donation = await this.findBySession(session);

    if (!donation) {
      this.logger.warn(
        `No se encontró la donación para la sesión de Stripe ${session.id}`,
      );
      return;
    }

    if (donation.status !== DonationStatus.PENDING) {
      this.logger.log(
        `Donación ${donation.id} ya está en "${donation.status}". Se omite la confirmación.`,
      );
      return;
    }

    const paymentIntentId = this.getId(session.payment_intent);
    let receiptUrl = donation.receiptUrl;
    let refunded = false;

    if (paymentIntentId) {
      const paymentIntent = await stripe.paymentIntents.retrieve(
        paymentIntentId,
        { expand: ['latest_charge'] },
      );
      const latestCharge = paymentIntent.latest_charge;
      if (latestCharge && typeof latestCharge !== 'string') {
        receiptUrl = latestCharge.receipt_url ?? receiptUrl;
        refunded = latestCharge.refunded;
      }
    }

    const changes = {
      status: refunded ? DonationStatus.REFUNDED : DonationStatus.SUCCEEDED,
      stripeSessionId: session.id,
      stripePaymentIntentId: paymentIntentId,
      stripeCustomerId: this.getId(session.customer),
      donorEmail: session.customer_details?.email || donation.donorEmail,
      donorName: session.customer_details?.name || donation.donorName,
      receiptUrl,
      donatedAt: new Date(),
    };

    // La condición sobre el estado evita pisar un reembolso simultáneo
    // y enviar dos veces el comprobante
    const result = await this.donationRepository.update(
      { id: donation.id, status: DonationStatus.PENDING },
      changes,
    );

    if (!result.affected || refunded) return;

    this.logger.log(
      `Donación ${donation.id} confirmada vía webhook de Stripe.`,
    );

    if (changes.donorEmail) {
      void this.notificationsEmailService.sendDonationReceipt(
        changes.donorEmail,
        {
          donorName: changes.donorName ?? undefined,
          amount: Number(donation.amount),
          dateDonor: changes.donatedAt,
          paymentId: paymentIntentId || donation.id,
          receiptUrl: receiptUrl ?? undefined,
        },
      );
    }
  }

  private async closePendingBySessionId(
    sessionId: string,
    status: DonationStatus,
  ): Promise<void> {
    await this.donationRepository.update(
      { stripeSessionId: sessionId, status: DonationStatus.PENDING },
      { status },
    );
  }

  // Reembolso total o contracargo perdido. Es definitivo.
  private async revoke(
    stripe: Stripe,
    paymentIntentId: string | null,
  ): Promise<void> {
    if (!paymentIntentId) return;

    let donation = await this.donationRepository.findOne({
      where: { stripePaymentIntentId: paymentIntentId },
    });

    // Si llega antes que la confirmación todavía no conocemos el pago:
    // se busca la donación a través de la sesión de checkout
    if (!donation) {
      const sessions = await stripe.checkout.sessions.list({
        payment_intent: paymentIntentId,
        limit: 1,
      });
      const session = sessions.data[0];
      donation = session ? await this.findBySession(session) : null;
    }

    if (!donation) {
      this.logger.warn(
        `No se encontró la donación del pago ${paymentIntentId}`,
      );
      return;
    }

    await this.donationRepository.update(donation.id, {
      status: DonationStatus.REFUNDED,
      stripePaymentIntentId: paymentIntentId,
    });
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
