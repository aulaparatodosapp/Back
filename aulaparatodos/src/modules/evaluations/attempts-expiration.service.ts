import {
    Injectable,
    Logger,
    OnApplicationBootstrap,
    BeforeApplicationShutdown,
} from '@nestjs/common';

import { AttemptsService } from './attempts.service';

@Injectable()
export class AttemptsExpirationService
    implements OnApplicationBootstrap, BeforeApplicationShutdown
{
    private readonly logger = new Logger(
        AttemptsExpirationService.name,
    );

    private readonly intervalMs = 30000;
    private readonly batchSize = 100;

    private interval: ReturnType<typeof setInterval> | null = null;

    private currentTask: Promise<void> | null = null;
    private stopping = false;

    constructor(
        private readonly attemptsService: AttemptsService,
    ) {}

    onApplicationBootstrap(): void {
        this.logger.log(
            'Procesamiento automático de intentos vencidos iniciado',
        );

        this.interval = setInterval(() => {
            this.scheduleProcessing();
        }, this.intervalMs);

        this.scheduleProcessing();
    }

    async beforeApplicationShutdown(): Promise<void> {
        this.stopping = true;

        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
        }

        if (this.currentTask) {
            this.logger.log(
                'Esperando la finalización de las correcciones en ejecución',
            );

            await this.currentTask;
        }

        this.logger.log(
            'Procesamiento automático de intentos vencidos detenido',
        );
    }

    private scheduleProcessing(): void {
        if (this.stopping || this.currentTask) {
            return;
        }

        this.currentTask = this.processExpiredAttempts()
            .finally(() => {
                this.currentTask = null;
            });
    }

    private async processExpiredAttempts(): Promise<void> {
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
        }
    }
}