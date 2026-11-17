import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const normaliseEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

// The only fields a person may send when registering.
// Anything else (role, status, emailVerifiedAt, ...) is rejected by the validation pipe.
export class RegisterDto {
  @Transform(normaliseEmail)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // Never trimmed: spaces can be part of a password.
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;

  @Transform(trimText)
  @IsString()
  @Length(1, 100)
  firstName!: string;

  @Transform(trimText)
  @IsString()
  @Length(1, 100)
  lastName!: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @Matches(/^\+?[0-9 ()-]{7,20}$/)
  phone?: string;
}
