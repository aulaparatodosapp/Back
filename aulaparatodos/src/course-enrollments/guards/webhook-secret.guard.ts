import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';

@Injectable()
export class WebhookSecretGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const expectedSecret = this.configService
      .get<string>('ENROLLMENTS_WEBHOOK_SECRET')
      ?.trim();

    if (!expectedSecret) {
      throw new ServiceUnavailableException(
        'ENROLLMENTS_WEBHOOK_SECRET no está configurado en el servidor',
      );
    }

    const request = context.switchToHttp().getRequest<Request>();
    const rawHeader = request.headers['x-webhook-secret'];
    const providedSecret = Array.isArray(rawHeader)
      ? rawHeader[0]?.trim()
      : rawHeader?.trim();

    if (!providedSecret) {
      throw new UnauthorizedException('Header x-webhook-secret requerido');
    }

    const expectedBuffer = Buffer.from(expectedSecret, 'utf8');
    const providedBuffer = Buffer.from(providedSecret, 'utf8');

    if (
      expectedBuffer.length !== providedBuffer.length ||
      !timingSafeEqual(expectedBuffer, providedBuffer)
    ) {
      throw new UnauthorizedException('Firma de webhook inválida');
    }

    return true;
  }
}
