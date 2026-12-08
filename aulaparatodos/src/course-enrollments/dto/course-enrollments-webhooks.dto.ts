import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { CourseApprovalStatus } from '../entities/course-enrollment.entity';
import { ModuleAccessStatus } from '../entities/module-access.entity';

export class WebhookModuleAccessDto {
  @ApiProperty({
    description: 'UUID del estudiante',
    example: '660e8400-e29b-41d4-a716-446655440000',
    format: 'uuid',
  })
  @IsUUID('4', { message: 'El userId debe ser un UUID válido' })
  @IsNotEmpty({ message: 'El userId es obligatorio' })
  userId!: string;

  @ApiProperty({
    description: 'UUID del curso',
    example: '550e8400-e29b-41d4-a716-446655440000',
    format: 'uuid',
  })
  @IsUUID('4', { message: 'El courseId debe ser un UUID válido' })
  @IsNotEmpty({ message: 'El courseId es obligatorio' })
  courseId!: string;

  @ApiPropertyOptional({
    description:
      'UUID del módulo específico (si se omite, se aplica a todos los módulos del curso)',
    example: '770e8400-e29b-41d4-a716-446655440000',
    format: 'uuid',
  })
  @IsOptional()
  @IsUUID('4', { message: 'El moduleId debe ser un UUID válido' })
  moduleId?: string;

  @ApiPropertyOptional({
    description: 'Estado de acceso al módulo (por defecto "pending")',
    enum: ModuleAccessStatus,
    default: ModuleAccessStatus.PENDING,
    example: ModuleAccessStatus.PENDING,
  })
  @IsOptional()
  @IsEnum(ModuleAccessStatus, {
    message: 'El estado de acceso debe ser pending, approved o rejected',
  })
  status?: ModuleAccessStatus;
}

export class WebhookCourseStatusDto {
  @ApiProperty({
    description: 'UUID del estudiante',
    example: '660e8400-e29b-41d4-a716-446655440000',
    format: 'uuid',
  })
  @IsUUID('4', { message: 'El userId debe ser un UUID válido' })
  @IsNotEmpty({ message: 'El userId es obligatorio' })
  userId!: string;

  @ApiProperty({
    description: 'UUID del curso',
    example: '550e8400-e29b-41d4-a716-446655440000',
    format: 'uuid',
  })
  @IsUUID('4', { message: 'El courseId debe ser un UUID válido' })
  @IsNotEmpty({ message: 'El courseId es obligatorio' })
  courseId!: string;

  @ApiProperty({
    description:
      'Estado de aprobación del curso (define si puede ver y descargar certificado)',
    enum: CourseApprovalStatus,
    example: CourseApprovalStatus.APPROVED,
  })
  @IsEnum(CourseApprovalStatus, {
    message: 'El estado del curso debe ser in_progress, approved o failed',
  })
  courseStatus!: CourseApprovalStatus;

  @ApiPropertyOptional({
    description: 'Calificación final del estudiante (0 a 100)',
    example: 95,
    minimum: 0,
    maximum: 100,
  })
  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'La nota final debe ser un número con hasta 2 decimales' },
  )
  @Min(0, { message: 'La nota final no puede ser menor a 0' })
  @Max(100, { message: 'La nota final no puede ser mayor a 100' })
  finalScore?: number;
}
