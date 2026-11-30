import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
  IsDateString,
  Matches,
  IsIn,
  Validate,
  Allow,
  ValidateIf,
  IsEnum,
} from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import { Expose, Transform } from 'class-transformer';
import type { TransformFnParams } from 'class-transformer';
import { UserRole } from '../../users/user.entity';
import {
  PHONE_COUNTRY_CODES,
  PhoneForCountryConstraint,
  normalizeNationalPhone,
} from '../../users/phone-countries';

function registrationData(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function registrationField(value: unknown, canonical: string, alias: string) {
  const data = registrationData(value);
  const clean = (field: unknown) =>
    typeof field === 'string' ? field.trim() : field;
  const original = clean(data[canonical]);
  const alternate = clean(data[alias]);

  if (
    original !== undefined &&
    alternate !== undefined &&
    original !== alternate
  ) {
    throw new BadRequestException(
      `Los campos ${canonical} y ${alias} no coinciden`,
    );
  }
  return original === undefined ? alternate : original;
}

function registrationPhone(value: unknown) {
  const data = registrationData(value);
  if (data.telefono === undefined) {
    return {
      phoneCountryCode: data.phoneCountryCode,
      phone:
        typeof data.phone === 'string'
          ? normalizeNationalPhone(data.phone)
          : data.phone,
    };
  }

  if (typeof data.telefono !== 'string') {
    throw new BadRequestException('El teléfono debe ser una cadena de texto');
  }
  const combined = normalizeNationalPhone(data.telefono);
  const phoneCountryCode = PHONE_COUNTRY_CODES.find((code) =>
    combined.startsWith(code),
  );
  if (!phoneCountryCode) {
    throw new BadRequestException(
      'El teléfono debe incluir un código de país válido',
    );
  }
  const phone = combined.slice(phoneCountryCode.length);
  if (
    (data.phoneCountryCode !== undefined &&
      data.phoneCountryCode !== phoneCountryCode) ||
    (data.phone !== undefined &&
      (typeof data.phone !== 'string' ||
        normalizeNationalPhone(data.phone) !== phone))
  ) {
    throw new BadRequestException('Los campos de teléfono no coinciden');
  }
  return { phoneCountryCode, phone };
}

export class RegisterDto {
  @Expose({ toClassOnly: true })
  @Transform(({ obj }: TransformFnParams) =>
    registrationField(obj, 'name', 'nombre'),
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @Expose({ toClassOnly: true })
  @Transform(({ obj }: TransformFnParams) =>
    registrationField(obj, 'lastName', 'apellido'),
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName!: string;

  @Expose({ toClassOnly: true })
  @Transform(({ obj }: TransformFnParams) =>
    registrationField(obj, 'birthDate', 'fechaNacimiento'),
  )
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  birthDate!: string;

  @Expose({ toClassOnly: true })
  @Transform(
    ({ obj }: TransformFnParams) => registrationPhone(obj).phoneCountryCode,
  )
  @IsIn(PHONE_COUNTRY_CODES)
  phoneCountryCode!: string;

  @Expose({ toClassOnly: true })
  @Transform(({ obj }: TransformFnParams) => registrationPhone(obj).phone)
  @IsString()
  @MaxLength(30)
  @Validate(PhoneForCountryConstraint)
  phone!: string;

  @Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  confirmPassword?: string;

  @Allow()
  nombre?: unknown;

  @Allow()
  apellido?: unknown;

  @Allow()
  telefono?: unknown;

  @Allow()
  fechaNacimiento?: unknown;
}

export class LoginDto {
  @Transform(({ value }: TransformFnParams): unknown =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  password!: string;
}

export class GoogleLoginDto {
  @IsString()
  @IsNotEmpty()
  idToken!: string;
}

export class CompleteProfileDto {
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName?: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ValidateIf(
    (dto: CompleteProfileDto) =>
      dto.phoneCountryCode !== undefined || dto.phone !== undefined,
  )
  @IsIn(PHONE_COUNTRY_CODES)
  phoneCountryCode?: string;

  @ValidateIf(
    (dto: CompleteProfileDto) =>
      dto.phoneCountryCode !== undefined || dto.phone !== undefined,
  )
  @IsString()
  @MaxLength(30)
  @Validate(PhoneForCountryConstraint)
  phone?: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  birthDate?: string;
}

export class UpdateRoleDto {
  @IsEnum(UserRole)
  role!: UserRole;
}
