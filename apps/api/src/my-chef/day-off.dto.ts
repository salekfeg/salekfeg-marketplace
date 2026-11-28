import { IsString, Matches } from 'class-validator';

// The only field allowed when blocking a day. Whether it is a real, allowed date is checked
// in the service, so the messages can be specific.
export class AddDayOffDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Enter a date like 2026-12-25.' })
  date!: string;
}