import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';

const normaliseEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

// The only fields a person may send when logging in.
export class LoginDto {
  @Transform(normaliseEmail)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // Never trimmed. No minimum length here: the rules for choosing a password
  // belong to registration, and login must not reveal them.
  @IsString()
  @Length(1, 128)
  password!: string;
}
