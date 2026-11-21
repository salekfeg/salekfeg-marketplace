import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { ListingStatus } from '../generated/prisma/client.js';

const trimText = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const toNumber = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? Number(value) : value;

// The only fields an admin may send when listing applications.
export class ListAdminRestaurantsQuery {
  @IsOptional()
  @IsIn(Object.values(ListingStatus))
  status?: ListingStatus;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;

  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(50)
  pageSize?: number;
}

// The only field allowed when rejecting or suspending. The owner can read this reason.
export class ReviewReasonDto {
  @Transform(trimText)
  @IsString()
  @Length(5, 500)
  reason!: string;
}