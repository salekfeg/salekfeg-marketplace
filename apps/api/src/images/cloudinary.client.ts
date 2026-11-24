import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { readCloudinaryConfig, type CloudinaryConfig } from './cloudinary-config.js';

export const IMAGES_UNAVAILABLE_MESSAGE =
  'Image uploads are not available right now.';

export interface StoredImage {
  format: string;
  bytes: number;
  width: number;
  height: number;
}

// The only place our API talks to Cloudinary. Errors from here carry no Cloudinary text,
// so nothing Cloudinary says can reach a visitor or the audit log.
@Injectable()
export class CloudinaryClient {
  private readonly logger = new Logger(CloudinaryClient.name);

  // Reads the settings each time. If they are missing the API still starts, and only the image
  // endpoints answer "not available". The problems are logged without any values.
  settings(): CloudinaryConfig {
    const result = readCloudinaryConfig(process.env);
    if (!result.ok) {
      this.logger.error(`Cloudinary is not set up: ${result.problems.join(' ')}`);
      throw new ServiceUnavailableException(IMAGES_UNAVAILABLE_MESSAGE);
    }
    return result.config;
  }

  private authorization(config: CloudinaryConfig): string {
    const credentials = Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString(
      'base64',
    );
    return `Basic ${credentials}`;
  }

  // Asks Cloudinary what it really stored. Returns null if there is nothing at that name.
  async getImage(publicId: string): Promise<StoredImage | null> {
    const config = this.settings();
    const path = publicId.split('/').map(encodeURIComponent).join('/');
    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/resources/image/upload/${path}`,
      { headers: { Authorization: this.authorization(config) } },
    );

    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Cloudinary answered HTTP ${response.status}`);
    }

    const body: unknown = await response.json().catch(() => null);
    if (typeof body !== 'object' || body === null) {
      throw new Error('Cloudinary sent an unreadable answer');
    }
    const { format, bytes, width, height } = body as Record<string, unknown>;
    if (typeof format !== 'string' || typeof bytes !== 'number') {
      throw new Error('Cloudinary sent an unexpected answer');
    }

    return {
      format: format.toLowerCase(),
      bytes,
      width: typeof width === 'number' ? width : 0,
      height: typeof height === 'number' ? height : 0,
    };
  }

  async deleteImage(publicId: string): Promise<void> {
    const config = this.settings();
    const params = new URLSearchParams();
    params.append('public_ids[]', publicId);

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/resources/image/upload?${params.toString()}`,
      {
        method: 'DELETE',
        headers: { Authorization: this.authorization(config) },
      },
    );
    if (!response.ok) {
      throw new Error(`Cloudinary answered HTTP ${response.status}`);
    }
  }
}