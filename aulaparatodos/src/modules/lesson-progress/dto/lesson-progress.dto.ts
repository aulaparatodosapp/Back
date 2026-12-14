import { ApiProperty } from '@nestjs/swagger';

export class CompleteLessonResponseDto {
  @ApiProperty({ format: 'uuid' })
  lessonId!: string;

  @ApiProperty({ format: 'uuid' })
  inscripcionId!: string;

  @ApiProperty({ example: true })
  completada!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
  })
  fechaCompletada!: Date;
}

export class LessonProgressItemDto {
  @ApiProperty({ format: 'uuid' })
  lessonId!: string;

  @ApiProperty({
    example: 'Introducción a la programación',
  })
  titulo!: string;

  @ApiProperty({ example: 1 })
  orden!: number;

  @ApiProperty({ example: false })
  esPremium!: boolean;

  @ApiProperty({ example: true })
  completada!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
  })
  fechaCompletada!: Date | null;
}

export class ProgressSummaryDto {
  @ApiProperty({ example: 10 })
  totalClases!: number;

  @ApiProperty({ example: 6 })
  clasesAccesibles!: number;

  @ApiProperty({ example: 4 })
  clasesBloqueadas!: number;

  @ApiProperty({ example: 3 })
  clasesCompletadas!: number;

  @ApiProperty({ example: 3 })
  clasesPendientes!: number;

  @ApiProperty({
    example: 50,
    minimum: 0,
    maximum: 100,
  })
  porcentajeProgreso!: number;
}

export class ModuleProgressResponseDto extends ProgressSummaryDto {
  @ApiProperty({ format: 'uuid' })
  moduloId!: string;

  @ApiProperty({
    example: 'Fundamentos de programación',
  })
  titulo!: string;

  @ApiProperty({ example: 1 })
  orden!: number;

  @ApiProperty({ example: true })
  accesoHabilitado!: boolean;

  @ApiProperty({ type: [LessonProgressItemDto] })
  clases!: LessonProgressItemDto[];
}

export class CourseProgressResponseDto extends ProgressSummaryDto {
  @ApiProperty({ format: 'uuid' })
  cursoId!: string;

  @ApiProperty({ format: 'uuid' })
  inscripcionId!: string;

  @ApiProperty({
    example: 'Programación básica',
  })
  titulo!: string;

  @ApiProperty({ example: false })
  accesoPremium!: boolean;

  @ApiProperty({ type: [ModuleProgressResponseDto] })
  modulos!: ModuleProgressResponseDto[];
}

export class AdminCourseProgressResponseDto extends CourseProgressResponseDto {
  @ApiProperty({ format: 'uuid' })
  estudianteId!: string;

  @ApiProperty({ example: 'Alumno Test Uno' })
  nombreEstudiante!: string;

  @ApiProperty({
    example: 'alumno1.test@aulaparatodos.com',
  })
  emailEstudiante!: string;

  @ApiProperty({ example: 'approved' })
  estadoInscripcion!: string;
}