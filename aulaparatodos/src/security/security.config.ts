import type { ConfigService } from '@nestjs/config';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import type { HelmetOptions } from 'helmet';

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export const helmetConfig: HelmetOptions = {
  // Permite consumir recursos/descargas desde el frontend en Vercel
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  // Evita romper Swagger UI (/api) y su favicon SVG inline
  contentSecurityPolicy: false,
};

export const AUTH_THROTTLE_LIMIT = {
  medium: { ttl: 60000, limit: 10 },
} as const;

export const throttlerConfig = (
  configService: ConfigService,
): ThrottlerModuleOptions => ({
  throttlers: [
    {
      name: 'short',
      ttl: parsePositiveInt(
        configService.get<string>('THROTTLE_SHORT_TTL'),
        1000,
      ),
      limit: parsePositiveInt(
        configService.get<string>('THROTTLE_SHORT_LIMIT'),
        15,
      ),
    },
    {
      name: 'medium',
      ttl: parsePositiveInt(
        configService.get<string>('THROTTLE_MEDIUM_TTL'),
        60000,
      ),
      limit: parsePositiveInt(
        configService.get<string>('THROTTLE_MEDIUM_LIMIT'),
        60,
      ),
    },
  ],
});
