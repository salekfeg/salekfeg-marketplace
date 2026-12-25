import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MAX_LINES, MAX_LINE_QUANTITY } from './order-money.js';

export const FULFILMENTS = ['COLLECTION', 'DELIVERY'] as const;

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// For optional text: leaving it blank clears the field.
const blankToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  return text === '' ? null : text;
};

// One dish in the cart. The name and the price are NEVER sent: the server looks them up.
export class OrderLineDto {
  @IsUUID()
  dishId!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_LINE_QUANTITY)
  quantity!: number;
}

// What is needed to work out a total.
export class QuoteOrderDto {
  @IsUUID()
  restaurantId!: string;

  @IsIn(FULFILMENTS)
  fulfilment!: (typeof FULFILMENTS)[number];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => OrderLineDto)
  lines!: OrderLineDto[];

  @ValidateIf((o: QuoteOrderDto) => o.fulfilment === 'DELIVERY')
  @Transform(trimText)
  @IsString()
  @Length(5, 20)
  deliveryPostcode?: string;
}

// The ONLY fields a customer may send when placing an order. A price, a total, a status, a customer
// id or a restaurant name can never be sent: the validation pipe rejects them. The delivery
// details are needed for delivery and ignored for collection.
export class PlaceOrderDto {
  @IsUUID()
  restaurantId!: string;

  // One new value per checkout attempt. Sending it again never makes a second order or charge.
  @IsUUID()
  checkoutKey!: string;

  @IsIn(FULFILMENTS)
  fulfilment!: (typeof FULFILMENTS)[number];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => OrderLineDto)
  lines!: OrderLineDto[];

  @ValidateIf((o: PlaceOrderDto) => o.fulfilment === 'DELIVERY')
  @Transform(trimText)
  @IsString()
  @Length(3, 200)
  deliveryAddressLine?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(100)
  deliveryCity?: string | null;

  // Whether it is a real postcode inside the restaurant's delivery area is checked by the order rules.
  @ValidateIf((o: PlaceOrderDto) => o.fulfilment === 'DELIVERY')
  @Transform(trimText)
  @IsString()
  @Length(5, 20)
  deliveryPostcode?: string;

  @IsOptional()
  @Transform(blankToNull)
  @IsString()
  @MaxLength(300)
  note?: string | null;

  // Used only when the account has no phone number.
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(20)
  phone?: string;

  // The payment provider's one-time token. Never a card number. Only the test payment needs it:
  // with Stripe, the customer pays on Stripe's own page instead.
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,100}$/)
  paymentToken?: string;
}

export class ReportProblemDto {
  @Transform(trimText)
  @IsString()
  @Length(3, 500)
  note!: string;
}
