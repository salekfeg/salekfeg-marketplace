import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MenuItemAvailability } from '../generated/prisma/client.js';

// The most a dish may cost: 10,000 pounds, written in pence.
export const MAX_PRICE_IN_PENCE = 1_000_000;

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// For optional text: leaving it blank clears the field.
const blankToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  return text === '' ? null : text;
};

const AVAILABILITIES = Object.values(MenuItemAvailability);

// The only field allowed when creating or renaming a category.
export class CategoryDto {
  @Transform(trimText)
  @IsString()
  @Length(2, 100)
  name!: string;
}

// The ONLY fields an owner may send when adding a dish.
// The restaurant, image and sort order can never be sent: the validation pipe rejects them.
// The price is a whole number of pence, so 850 means 8.50 pounds. Decimals are refused.
export class CreateItemDto {
  @IsUUID()
  categoryId!: string;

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
  priceInPence!: number;

  @ValidateIf((o: CreateItemDto) => o.availability !== undefined)
  @IsIn(AVAILABILITIES)
  availability?: MenuItemAvailability;
}

// Every field is optional when editing, but one that is sent must be valid.
export class UpdateItemDto {
  @ValidateIf((o: UpdateItemDto) => o.categoryId !== undefined)
  @IsUUID()
  categoryId?: string;

  @ValidateIf((o: UpdateItemDto) => o.name !== undefined)
  @Transform(trimText)
  @IsString()
  @Length(2, 100)
  name?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ValidateIf((o: UpdateItemDto) => o.priceInPence !== undefined)
  @IsInt()
  @Min(1)
  @Max(MAX_PRICE_IN_PENCE)
  priceInPence?: number;

  @ValidateIf((o: UpdateItemDto) => o.availability !== undefined)
  @IsIn(AVAILABILITIES)
  availability?: MenuItemAvailability;
}