import {
    IsString,
    IsNotEmpty,
    IsBoolean,
    IsInt,
    IsNumber,
    IsArray,
    Min,
    Max,
    Matches,
    ArrayMinSize,
    ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
    ApiProperty,
    PartialType,
} from '@nestjs/swagger';

export class CreateQuestionOptionDto {
    @ApiProperty({
        description: 'Texto de la opción de respuesta',
        example: 'POST',
    })
    @IsString()
    @IsNotEmpty()
    @Matches(/\S/, {
        message: 'La opción no puede contener solamente espacios',
    })
    texto!: string;

    @ApiProperty({
        description: 'Indica si la opción es correcta',
        example: true,
    })
    @IsBoolean()
    esCorrecta!: boolean;

    @ApiProperty({
        description: 'Posición de la opción dentro de la pregunta',
        example: 1,
        minimum: 1,
    })
    @IsInt()
    @Min(1)
    @Max(2147483647)
    orden!: number;
}

export class CreateQuestionDto {
    @ApiProperty({
        description: 'Enunciado de la pregunta',
        example: '¿Qué método HTTP se utiliza para crear un recurso?',
    })
    @IsString()
    @IsNotEmpty()
    @Matches(/\S/, {
        message: 'El enunciado no puede contener solamente espacios',
    })
    enunciado!: string;

    @ApiProperty({
        description: 'Puntaje otorgado por responder correctamente',
        example: 20,
        minimum: 0.01,
        maximum: 999999.99,
    })
    @IsNumber({ maxDecimalPlaces: 2 })
    @Min(0.01)
    @Max(999999.99)
    puntaje!: number;

    @ApiProperty({
        description: 'Posición de la pregunta dentro de la evaluación',
        example: 1,
        minimum: 1,
    })
    @IsInt()
    @Min(1)
    @Max(2147483647)
    orden!: number;

    @ApiProperty({
        description:
            'Opciones de respuesta. Debe existir exactamente una opción correcta.',
        type: [CreateQuestionOptionDto],
        minItems: 2,
        example: [
            {
                texto: 'GET',
                esCorrecta: false,
                orden: 1,
            },
            {
                texto: 'POST',
                esCorrecta: true,
                orden: 2,
            },
            {
                texto: 'DELETE',
                esCorrecta: false,
                orden: 3,
            },
            {
                texto: 'PATCH',
                esCorrecta: false,
                orden: 4,
            },
        ],
    })
    @IsArray()
    @ArrayMinSize(2)
    @ValidateNested({ each: true })
    @Type(() => CreateQuestionOptionDto)
    opciones!: CreateQuestionOptionDto[];
}

export class UpdateQuestionDto extends PartialType(
    CreateQuestionDto,
    { skipNullProperties: false },
) {}