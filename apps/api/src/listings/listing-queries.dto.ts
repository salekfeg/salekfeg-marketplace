import { Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Shared paging rules. The only fields a visitor may send are listed here.
class PagingQuery {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? Number(value) : value))
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? Number(value) : value))
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize?: number;
}

export class ListRestaurantsQuery extends PagingQuery {
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(100)
  cuisine?: string;
}

export class ListChefsQuery extends PagingQuery {
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(100)
  area?: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(100)
  cuisine?: string;
}