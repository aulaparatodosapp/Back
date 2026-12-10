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
  ValidateIf,
  IsEnum,
} from 'class-validator';
import { UserRole } from '../../users/user.entity';
import {
  PHONE_COUNTRY_CODES,
  PhoneForCountryConstraint,
} from '../../users/phone-countries';

export class RegisterDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName!: string;

  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  birthDate!: string;

  @IsIn(PHONE_COUNTRY_CODES)
  phoneCountryCode!: string;

  @IsString()
  @MaxLength(30)
  @Validate(PhoneForCountryConstraint)
  phone!: string;

  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  confirmPassword!: string;
}

export class LoginDto {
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

export class ForgotPasswordDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class ResetPasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  token!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  confirmPassword!: string;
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
