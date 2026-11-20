import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { CUISINES } from '../common/cuisines.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// For optional text: leaving it blank clears the field.
const blankToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  return text === '' ? null : text;
};

// The ONLY fields an owner may send about their restaurant. Everything is optional here:
// creating requires a name, and submitting requires the full set. Both are checked in the service.
// Status, owner, web address, image and rejection reason can never be sent (the validation pipe rejects them).
export class RestaurantDetailsDto {
  // A name can be changed, but never cleared.
  @ValidateIf((o: RestaurantDetailsDto) => o.name !== undefined)
  @Transform(trimText)
  @IsString()
  @Length(2, 100)
  name?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ValidateIf((o: RestaurantDetailsDto) => o.cuisines !== undefined)
  @IsArray()
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsIn(CUISINES, { each: true })
  cuisines?: string[];

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @Matches(/^\+?[0-9 ()-]{7,20}$/)
  phone?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(200)
  addressLine?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(100)
  city?: string | null;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @Matches(/^[A-Za-z0-9 ]{3,10}$/)
  postcode?: string | null;
}