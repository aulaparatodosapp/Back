import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import type { Repository } from 'typeorm';
import type { NotificationsEmailService } from '../src/notifications-email/notifications-email.service';
import { DonationsRepository } from '../src/donations/donations.repository';
import { Donation, DonationStatus } from '../src/donations/entities/donation.entity';

const SECRET = 'whsec_prueba';

describe('Webhook de Stripe', () => {
  let donation: Donation;
  let charge: { refunded: boolean; receipt_url: string };
  let sendReceipt: ReturnType<typeof jest.fn>;
  let webhook: (type: string, object: object) => Promise<unknown>;

  const session = (paymentStatus = 'paid') => ({
    id: 'cs_1',
    payment_status: paymentStatus,
    payment_intent: 'pi_1',
    customer: null,
    customer_details: null,
    metadata: { donationId: 'don_1' },
  });
  const completed = (status?: string) =>
    webhook('checkout.session.completed', session(status));
  const fullRefund = () =>
    webhook('charge.refunded', { refunded: true, payment_intent: 'pi_1' });

  beforeEach(() => {
    donation = Object.assign(new Donation(), {
      id: 'don_1',
      stripeSessionId: 'cs_1',
      stripePaymentIntentId: null,
      amount: 1,
      donorEmail: 'donante@example.invalid',
      status: DonationStatus.PENDING,
    });
    charge = { refunded: false, receipt_url: 'https://example.invalid/r' };
    sendReceipt = jest.fn();

    const matches = (where: Partial<Donation>) =>
      Object.entries(where).every(
        ([key, value]) => donation[key as keyof Donation] === value,
      );
    const repository = {
      findOne: ({ where }: { where: Partial<Donation> }) =>
        Promise.resolve(matches(where) ? { ...donation } : null),
      update: (where: string | Partial<Donation>, changes: object) => {
        const found = matches(
          typeof where === 'string' ? { id: where } : where,
        );
        if (found) Object.assign(donation, changes);
        return Promise.resolve({ affected: found ? 1 : 0 });
      },
    } as unknown as Repository<Donation>;

    const settings: Record<string, string> = {
      STRIPE_SECRET_KEY: 'sk_test_prueba',
      STRIPE_WEBHOOK_SECRET: SECRET,
    };
    const service = new DonationsRepository(
      repository,
      { get: (key: string) => settings[key] } as unknown as ConfigService,
      {
        sendDonationReceipt: sendReceipt,
      } as unknown as NotificationsEmailService,
    );

    // La firma se verifica de verdad; solo se simulan las consultas a la API
    const stripe = new Stripe('sk_test_prueba');
    Object.assign(stripe.paymentIntents, {
      retrieve: () => Promise.resolve({ latest_charge: charge }),
    });
    Object.assign(stripe.checkout.sessions, {
      list: () => Promise.resolve({ data: [session()] }),
    });
    Object.assign(service, { stripe });

    webhook = (type, object) => {
      const payload = JSON.stringify({ type, data: { object } });
      const signature = stripe.webhooks.generateTestHeaderString({
        payload,
        secret: SECRET,
      });
      return service.handleWebhook(signature, Buffer.from(payload));
    };
  });

  it('confirma un pago acreditado y envía un solo comprobante', async () => {
    await completed();
    await completed();

    expect(donation.status).toBe(DonationStatus.SUCCEEDED);
    expect(sendReceipt).toHaveBeenCalledTimes(1);
  });

  it('no confirma una sesión completada sin pago', async () => {
    await completed('unpaid');

    expect(donation.status).toBe(DonationStatus.PENDING);
    expect(sendReceipt).not.toHaveBeenCalled();
  });

  it('confirma o descarta un pago diferido según su resultado', async () => {
    await completed('unpaid');
    await webhook('checkout.session.async_payment_succeeded', session());
    expect(donation.status).toBe(DonationStatus.SUCCEEDED);

    donation.status = DonationStatus.PENDING;
    await webhook('checkout.session.async_payment_failed', session('unpaid'));
    await completed();
    expect(donation.status).toBe(DonationStatus.FAILED);
  });

  it('no revive una donación cancelada', async () => {
    await webhook('checkout.session.expired', session('unpaid'));
    await completed();

    expect(donation.status).toBe(DonationStatus.CANCELED);
  });

  it('ignora un reembolso parcial', async () => {
    await completed();
    await webhook('charge.refunded', {
      refunded: false,
      payment_intent: 'pi_1',
    });

    expect(donation.status).toBe(DonationStatus.SUCCEEDED);
  });

  it('un reembolso total es definitivo ante reintentos', async () => {
    await completed();
    await fullRefund();
    await completed();

    expect(donation.status).toBe(DonationStatus.REFUNDED);
  });

  it('aplica un reembolso que llega antes que la confirmación', async () => {
    await fullRefund();
    await completed();

    expect(donation.status).toBe(DonationStatus.REFUNDED);
    expect(sendReceipt).not.toHaveBeenCalled();
  });

  it('no confirma un pago que ya figura reembolsado', async () => {
    charge.refunded = true;
    await completed();

    expect(donation.status).toBe(DonationStatus.REFUNDED);
    expect(sendReceipt).not.toHaveBeenCalled();
  });

  it.each([
    ['lost', DonationStatus.REFUNDED],
    ['won', DonationStatus.SUCCEEDED],
  ])('disputa cerrada como %s', async (result, expected) => {
    await completed();
    await webhook('charge.dispute.closed', {
      status: result,
      payment_intent: 'pi_1',
    });

    expect(donation.status).toBe(expected);
  });

  it('rechaza una firma inválida', async () => {
    const service = new DonationsRepository(
      {} as Repository<Donation>,
      { get: () => 'sk_test_prueba' } as unknown as ConfigService,
      {} as NotificationsEmailService,
    );

    await expect(
      service.handleWebhook('t=1,v1=falsa', Buffer.from('{}')),
    ).rejects.toThrow('Firma');
  });
});
