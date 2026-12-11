import {
    Injectable,
    Logger,
    OnApplicationBootstrap,
    OnApplicationShutdown,
} from '@nestjs/common';

import { AttemptsService } from './attempts.service';

@Injectable()
export class AttemptsExpirationService
    implements OnApplicationBootstrap, OnApplicationShutdown
{
    private readonly logger = new Logger(
        AttemptsExpirationService.name,
    );

    private readonly intervalMs = 30000;
    private readonly batchSize = 100;

    private interval: ReturnType<typeof setInterval> | null = null;

    private running = false;
    private stopping = false;

    constructor(
        private readonly attemptsService: AttemptsService,
    ) {}

    onApplicationBootstrap(): void {
        this.logger.log(
            'Procesamiento automático de intentos vencidos iniciado',
        );

        this.interval = setInterval(() => {
            void this.processExpiredAttempts();
        }, this.intervalMs);

        void this.processExpiredAttempts();
    }

    onApplicationShutdown(): void {
        this.stopping = true;

        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
        }

        this.logger.log(
            'Procesamiento automático de intentos vencidos detenido',
        );
    }

    private async processExpiredAttempts(): Promise<void> {
        if (this.running || this.stopping) {
            return;
        }

        this.running = true;

        try {
            const corrected =
                await this.attemptsService.correctExpiredAttempts(
                    this.batchSize,
                );

            if (corrected > 0) {
                this.logger.log(
                    `${corrected} intento(s) vencido(s) corregido(s) automáticamente`,
                );
            }
        } catch (error) {
            this.logger.error(
                'Error al procesar los intentos vencidos',
                error instanceof Error
                    ? error.stack
                    : String(error),
            );
        } finally {
            this.running = false;
        }
    }
}