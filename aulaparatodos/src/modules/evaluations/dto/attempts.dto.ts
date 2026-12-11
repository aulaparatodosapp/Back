import {
    IsUUID,
    IsNotEmpty,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SaveStudentAnswerDto {
    @ApiProperty({
        description:
            'UUID de la opción seleccionada por el estudiante',
        example: '22222222-2222-4222-8222-222222222222',
        format: 'uuid',
    })
    @IsUUID()
    @IsNotEmpty()
    opcionId!: string;
}