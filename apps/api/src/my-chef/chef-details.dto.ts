import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { CUISINES } from '../common/cuisines.js';
import { PLACE_NAME_PATTERN, cleanPlaceList } from '../common/place-names.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// For optional text: leaving it blank clears the field.
const blankToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  return text === '' ? null : text;
};

// Trims each item, drops blanks, and removes repeats that only differ by capital letters.
const cleanTextList = ({ value }: { value: unknown }) => {
  if (!Array.isArray(value)) return value;

  const seen = new Set<string>();
  const cleaned: unknown[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      cleaned.push(item);
      continue;
    }
    const text = item.trim().replace(/\s+/g, ' ');
    if (text === '' || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    cleaned.push(text);
  }
  return cleaned;
};

// Capitalises every place name the same way searches do, and drops blanks and repeats.
const cleanPlaces = ({ value }: { value: unknown }) => {
  if (!Array.isArray(value)) return value;
  if (!value.every((item) => typeof item === 'string')) return value;
  return cleanPlaceList(value as string[]);
};

// Puts the days in order. Anything that is not a list of numbers is left for the validators to refuse.
const sortNumbers = ({ value }: { value: unknown }) =>
  Array.isArray(value) && value.every((item) => typeof item === 'number')
    ? [...(value as number[])].sort((a, b) => a - b)
    : value;

// The ONLY fields a chef may send about their profile. Everything is optional here:
// creating requires a display name, and submitting requires more. Both are checked in the service.
// Status, owner, web address, photo, rejection reason and the declaration time can never be sent
// (the validation pipe rejects them).
export class ChefDetailsDto {
  // A name can be changed, but never cleared.
  @ValidateIf((o: ChefDetailsDto) => o.displayName !== undefined)
  @Transform(trimText)
  @IsString()
  @Length(2, 100)
  displayName?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(1500)
  bio?: string | null;

  // Sending null clears it.
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  yearsOfExperience?: number | null;

  @ValidateIf((o: ChefDetailsDto) => o.specialities !== undefined)
  @Transform(cleanTextList)
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(2, 40, { each: true })
  specialities?: string[];

  @ValidateIf((o: ChefDetailsDto) => o.cuisines !== undefined)
  @IsArray()
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsIn(CUISINES, { each: true })
  cuisines?: string[];

  @ValidateIf((o: ChefDetailsDto) => o.serviceAreas !== undefined)
  @Transform(cleanPlaces)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Matches(PLACE_NAME_PATTERN, { each: true })
  serviceAreas?: string[];

  // The days of the week the chef takes bookings: 1 is Monday and 7 is Sunday.
  @ValidateIf((o: ChefDetailsDto) => o.availableWeekdays !== undefined)
  @Transform(sortNumbers)
  @IsArray()
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  availableWeekdays?: number[];

  @ValidateIf((o: ChefDetailsDto) => o.minimumNoticeDays !== undefined)
  @IsInt()
  @Min(0)
  @Max(60)
  minimumNoticeDays?: number;
}

// The only thing sent when submitting for review: the food safety declaration, which must be true.
export class SubmitChefDto {
  @Equals(true, {
    message: 'Please confirm the food safety declaration before submitting.',
  })
  foodSafetyDeclaration!: boolean;
}