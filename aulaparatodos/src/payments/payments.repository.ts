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
import { CreatePaymentDto } from './dto/create-payment.dto';
import { Payment, PaymentStatus } from './entities/payment.entity';

export interface CheckoutSessionResponse {
  paymentId: string;
  sessionId: string;
  checkoutUrl: string | null;
}

export interface WebhookResponse {
  received: boolean;
  eventType: string;
}

@Injectable()
export class PaymentsRepository {
  private readonly logger = new Logger(PaymentsRepository.name);
  private stripe: Stripe | null = null;

  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    private readonly configService: ConfigService,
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
    createPaymentDto: CreatePaymentDto,
  ): Promise<CheckoutSessionResponse> {
    const stripe = this.getStripeClient();
    const defaultCurrency: string =
      this.configService.get('STRIPE_CURRENCY') || 'usd';
    const currency = (
      createPaymentDto.currency || defaultCurrency
    ).toLowerCase();
    const frontendUrl: string =
      this.configService.get('FRONTEND_URL') || 'http://localhost:3000';

    const payment = this.paymentRepository.create({
      amount: createPaymentDto.amount,
      currency,
      status: PaymentStatus.PENDING,
      userId: createPaymentDto.userId ?? null,
      donorName: createPaymentDto.donorName ?? null,
      donorEmail: createPaymentDto.donorEmail ?? null,
      description: createPaymentDto.description ?? 'Donación Aula Para Todos',
    });

    const savedPayment = await this.paymentRepository.save(payment);

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: createPaymentDto.donorEmail,
      line_items: [
        {
          price_data: {
            currency,
            unit_amount: Math.round(createPaymentDto.amount * 100),
            product_data: {
              name: createPaymentDto.description || 'Donación Aula Para Todos',
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        paymentId: savedPayment.id,
        userId: createPaymentDto.userId ?? '',
      },
      success_url: `${frontendUrl}/payments/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${frontendUrl}/payments/cancel`,
    });

    savedPayment.stripeSessionId = session.id;
    await this.paymentRepository.save(savedPayment);

    return {
      paymentId: savedPayment.id,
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
        await this.updateStatusBySessionId(session.id, PaymentStatus.CANCELED);
        break;
      }
      case 'payment_intent.payment_failed': {
        const paymentIntent = event.data.object as Stripe.PaymentIntent;
        await this.updateStatusByPaymentIntentId(
          paymentIntent.id,
          PaymentStatus.FAILED,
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
            PaymentStatus.REFUNDED,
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
    let payment = await this.paymentRepository.findOne({
      where: { stripeSessionId: session.id },
    });

    if (!payment && session.metadata?.paymentId) {
      payment = await this.paymentRepository.findOne({
        where: { id: session.metadata.paymentId },
      });
    }

    if (!payment) {
      this.logger.warn(
        `No se encontró el pago para la sesión de Stripe ${session.id}`,
      );
      return;
    }

    if (payment.status === PaymentStatus.SUCCEEDED) {
      this.logger.log(
        `Pago ${payment.id} ya había sido confirmado previamente. Se omite reprocesamiento.`,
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

    let receiptUrl: string | null = payment.receiptUrl;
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

    payment.status = PaymentStatus.SUCCEEDED;
    payment.stripeSessionId = session.id;
    payment.stripePaymentIntentId = paymentIntentId;
    payment.stripeCustomerId = customerId;
    payment.donorEmail = session.customer_details?.email || payment.donorEmail;
    payment.donorName = session.customer_details?.name || payment.donorName;
    payment.receiptUrl = receiptUrl;
    payment.paidAt = new Date();

    await this.paymentRepository.save(payment);
    this.logger.log(`Pago ${payment.id} confirmado vía webhook de Stripe.`);
  }

  private async updateStatusBySessionId(
    sessionId: string,
    status: PaymentStatus,
  ): Promise<void> {
    const payment = await this.paymentRepository.findOne({
      where: { stripeSessionId: sessionId },
    });
    if (!payment) {
      return;
    }
    payment.status = status;
    await this.paymentRepository.save(payment);
  }

  private async updateStatusByPaymentIntentId(
    paymentIntentId: string,
    status: PaymentStatus,
  ): Promise<void> {
    const payment = await this.paymentRepository.findOne({
      where: { stripePaymentIntentId: paymentIntentId },
    });
    if (!payment) {
      return;
    }
    payment.status = status;
    await this.paymentRepository.save(payment);
  }

  async findAll(status?: PaymentStatus, userId?: string): Promise<Payment[]> {
    const where: FindOptionsWhere<Payment> = {};
    if (status) {
      where.status = status;
    }
    if (userId) {
      where.userId = userId;
    }

    return this.paymentRepository.find({
      where,
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string): Promise<Payment> {
    const payment = await this.paymentRepository.findOne({ where: { id } });
    if (!payment) {
      throw new NotFoundException(`Pago con id ${id} no encontrado.`);
    }
    return payment;
  }

  async findBySessionId(sessionId: string): Promise<Payment> {
    const payment = await this.paymentRepository.findOne({
      where: { stripeSessionId: sessionId },
    });
    if (!payment) {
      throw new NotFoundException(
        `Pago para la sesión ${sessionId} no encontrado.`,
      );
    }
    return payment;
  }
}
