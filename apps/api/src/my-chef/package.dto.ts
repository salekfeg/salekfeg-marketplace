import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_PRICE_IN_PENCE } from '../my-restaurant/menu.dto.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// For optional text: leaving it blank clears the field.
const blankToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  return text === '' ? null : text;
};

// The ONLY fields a chef may send when adding a package.
// The profile, sort order and id can never be sent: the validation pipe rejects them.
// The price is a GUIDE, as a whole number of pence, so 25000 means 250.00 pounds.
// The final price is agreed in the booking.
export class CreatePackageDto {
  @Transform(trimText)
  @IsString()
  @Length(2, 100)
  name!: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsInt()
  @Min(1)
  @Max(MAX_PRICE_IN_PENCE)
  indicativePriceInPence!: number;

  // False hides the package from the public profile. Leaving it out means visible.
  @ValidateIf((o: CreatePackageDto) => o.isActive !== undefined)
  @IsBoolean()
  isActive?: boolean;
}

// Every field is optional when editing, but one that is sent must be valid.
export class UpdatePackageDto {
  @ValidateIf((o: UpdatePackageDto) => o.name !== undefined)
  @Transform(trimText)
  @IsString()
  @Length(2, 100)
  name?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ValidateIf((o: UpdatePackageDto) => o.indicativePriceInPence !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_PRICE_IN_PENCE)
  indicativePriceInPence?: number;

  @ValidateIf((o: UpdatePackageDto) => o.isActive !== undefined)
  @IsBoolean()
  isActive?: boolean;
}