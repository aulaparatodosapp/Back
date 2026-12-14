import {
    IsString,
    IsNotEmpty,
    IsOptional,
    MaxLength,
    IsDateString,
    IsInt,
    IsNumber,
    Min,
    Max,
    Matches,
} from 'class-validator';
import {
    ApiProperty,
    ApiPropertyOptional,
    PartialType,
} from '@nestjs/swagger';

export class CreateEvaluationDto {
    @ApiProperty({
        description: 'Título de la evaluación',
        example: 'Evaluación de JavaScript básico',
        maxLength: 150,
    })
    @IsString()
    @IsNotEmpty()
    @Matches(/\S/, {
        message: 'El título no puede contener solamente espacios',
    })
    @MaxLength(150)
    titulo!: string;

    @ApiPropertyOptional({
        description: 'Descripción e instrucciones de la evaluación',
        example: 'Seleccionar una única respuesta por pregunta.',
    })
    @IsOptional()
    @IsString()
    descripcion?: string;

    @ApiProperty({
        description: 'Fecha y hora de apertura de la evaluación',
        example: '2026-12-15T08:00:00-03:00',
    })
    @IsDateString({ strict: true, strictSeparator: true })
    @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/, {
        message: 'La fecha de inicio debe incluir hora y zona horaria',
    })
    fechaInicio!: string;

    @ApiProperty({
        description: 'Fecha y hora de cierre de la evaluación',
        example: '2026-12-20T23:59:00-03:00',
    })
    @IsDateString({ strict: true, strictSeparator: true })
    @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/, {
        message: 'La fecha de fin debe incluir hora y zona horaria',
    })
    fechaFin!: string;

    @ApiProperty({
        description: 'Duración máxima de cada intento en minutos',
        example: 60,
        minimum: 1,
        maximum: 2147483647,
    })
    @IsInt()
    @Min(1)
    @Max(2147483647)
    duracionMinutos!: number;

    @ApiProperty({
        description: 'Cantidad máxima de intentos permitidos',
        example: 3,
        minimum: 1,
        maximum: 2147483647,
    })
    @IsInt()
    @Min(1)
    @Max(2147483647)
    intentosMaximos!: number;

    @ApiProperty({
        description: 'Porcentaje mínimo necesario para aprobar',
        example: 70,
        minimum: 0.01,
        maximum: 100,
    })
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    @Max(100)
    porcentajeAprobacion!: number;
}

export class UpdateEvaluationDto extends PartialType(
    CreateEvaluationDto,
    { skipNullProperties: false },
) {}