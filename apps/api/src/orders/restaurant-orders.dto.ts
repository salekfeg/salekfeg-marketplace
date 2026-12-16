import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export const RESTAURANT_MOVES = [
  'ACCEPTED',
  'PREPARING',
  'READY',
  'OUT_FOR_DELIVERY',
  'COMPLETED',
  'REJECTED',
] as const;

export class RestaurantMoveDto {
  @IsIn(RESTAURANT_MOVES)
  status!: (typeof RESTAURANT_MOVES)[number];

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class RestaurantOrdersQueryDto {
  @IsOptional()
  @IsIn(['active', 'past'])
  view?: 'active' | 'past';
}
