import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class RequestBookingDto {
  @IsUUID()
  packageId!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  time!: string;

  @IsInt()
  @Min(1)
  @Max(50)
  guests!: number;

  @IsBoolean()
  hasIngredients!: boolean;

  @Transform(trim)
  @IsString()
  @Length(5, 200)
  addressLine!: string;

  @Transform(trim)
  @IsString()
  @Length(5, 10)
  postcode!: string;

  // Used only when the account has no phone number.
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class QuoteBookingDto {
  @IsInt()
  @Min(100)
  @Max(500_000)
  priceInPence!: number; // for the cooking

  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(500_000)
  ingredientsInPence?: number;
}

export class DeclineBookingDto {
  @Transform(trim)
  @IsString()
  @Length(3, 300)
  reason!: string;
}
