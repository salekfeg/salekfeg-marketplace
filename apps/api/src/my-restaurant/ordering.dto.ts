import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  MAX_DELIVERY_AREAS,
  MAX_DELIVERY_FEE_IN_PENCE,
  MAX_MINIMUM_ORDER_IN_PENCE,
  MAX_PREP_MINUTES,
  MIN_PREP_MINUTES,
  POSTCODE_AREA_PATTERN,
  cleanPostcodeAreas,
} from '../orders/ordering-rules.js';

// Capitalises and tidies every area, and drops blanks and repeats. Anything that is not a list of
// text is left alone, for the validators to refuse.
const cleanAreas = ({ value }: { value: unknown }) =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? cleanPostcodeAreas(value as string[])
    : value;

// The ONLY fields an owner may send about ordering. Every field is optional, but one that is sent
// must be valid, and null is never accepted. Money is in whole pence. Status, owner and id can never
// be sent: the validation pipe rejects them.
export class OrderingSettingsDto {
  @ValidateIf((o: OrderingSettingsDto) => o.acceptsCollection !== undefined)
  @IsBoolean()
  acceptsCollection?: boolean;

  @ValidateIf((o: OrderingSettingsDto) => o.acceptsDelivery !== undefined)
  @IsBoolean()
  acceptsDelivery?: boolean;

  @ValidateIf((o: OrderingSettingsDto) => o.deliveryFeeInPence !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_DELIVERY_FEE_IN_PENCE)
  deliveryFeeInPence?: number;

  @ValidateIf((o: OrderingSettingsDto) => o.minimumOrderInPence !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_MINIMUM_ORDER_IN_PENCE)
  minimumOrderInPence?: number;

  @ValidateIf((o: OrderingSettingsDto) => o.deliveryPostcodeAreas !== undefined)
  @Transform(cleanAreas)
  @IsArray()
  @ArrayMaxSize(MAX_DELIVERY_AREAS)
  @IsString({ each: true })
  @Matches(POSTCODE_AREA_PATTERN, {
    each: true,
    message:
      'Each delivery area must be the first part of a postcode, like M1 or SW1A.',
  })
  deliveryPostcodeAreas?: string[];

  @ValidateIf((o: OrderingSettingsDto) => o.prepTimeMinutes !== undefined)
  @IsInt()
  @Min(MIN_PREP_MINUTES)
  @Max(MAX_PREP_MINUTES)
  prepTimeMinutes?: number;

  @ValidateIf((o: OrderingSettingsDto) => o.ordersPaused !== undefined)
  @IsBoolean()
  ordersPaused?: boolean;
}

// One opening period. The times are minutes after midnight in UK time, so 9:30 is 570.
// Whether the periods fit together (no overlaps and so on) is checked in the service.
export class OpeningPeriodDto {
  @IsInt()
  @Min(1)
  @Max(7)
  weekday!: number;

  @IsInt()
  @Min(0)
  @Max(1439)
  opensAtMinute!: number;

  @IsInt()
  @Min(1)
  @Max(1440)
  closesAtMinute!: number;
}

// The whole week, sent in one go. An empty list clears the hours.
export class OpeningHoursDto {
  @IsArray()
  @ArrayMaxSize(21)
  @ValidateNested({ each: true })
  @Type(() => OpeningPeriodDto)
  periods!: OpeningPeriodDto[];
}