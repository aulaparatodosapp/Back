import {
    IsOptional,
    IsString,
    IsInt,
    IsEnum,
    Min,
    Max,
    MaxLength,
} from 'class-validator';

import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

export enum EvaluationResultStatus {
    SIN_RENDIR = 'not_started',
    EN_PROGRESO = 'in_progress',
    APROBADO = 'approved',
    REINTENTO_DISPONIBLE = 'retry_available',
    DESAPROBADO = 'failed',
}

export class FilterResultsDto {
    @ApiPropertyOptional({
        description: 'Número de página',
        default: 1,
        minimum: 1,
    })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    page: number = 1;

    @ApiPropertyOptional({
        description: 'Cantidad de resultados por página',
        default: 10,
        minimum: 1,
        maximum: 100,
    })
    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(100)
    limit: number = 10;

    @ApiPropertyOptional({
        description:
            'Buscar por nombre, apellido o correo electrónico',
        example: 'Juan',
    })
    @IsOptional()
    @IsString()
    @MaxLength(150)
    search?: string;

    @ApiPropertyOptional({
        description: 'Estado del resultado del estudiante',
        enum: EvaluationResultStatus,
    })
    @IsOptional()
    @IsEnum(EvaluationResultStatus)
    status?: EvaluationResultStatus;
}