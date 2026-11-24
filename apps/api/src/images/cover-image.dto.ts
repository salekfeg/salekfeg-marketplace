import { IsString, MaxLength } from 'class-validator';

// The only thing the browser sends when it confirms an upload: the file name we gave it.
// It never sends an address, a size or a format. We read those from Cloudinary ourselves.
export class ConfirmCoverImageDto {
  @IsString()
  @MaxLength(200)
  publicId!: string;
}