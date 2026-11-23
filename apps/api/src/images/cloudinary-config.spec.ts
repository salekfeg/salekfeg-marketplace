import { readCloudinaryConfig } from './cloudinary-config.js';

const valid = {
  CLOUDINARY_CLOUD_NAME: 'demo-cloud',
  CLOUDINARY_API_KEY: '123456789012345',
  CLOUDINARY_API_SECRET: 'abcdefghijklmnopqrstuvwxyz1',
};

describe('readCloudinaryConfig', () => {
  it('accepts a complete, valid set of settings', () => {
    expect(readCloudinaryConfig(valid)).toEqual({
      ok: true,
      config: {
        cloudName: 'demo-cloud',
        apiKey: '123456789012345',
        apiSecret: 'abcdefghijklmnopqrstuvwxyz1',
      },
    });
  });

  it('trims spaces around the values', () => {
    const result = readCloudinaryConfig({
      CLOUDINARY_CLOUD_NAME: '  demo-cloud ',
      CLOUDINARY_API_KEY: ' 123456789012345 ',
      CLOUDINARY_API_SECRET: ' abcdefghijklmnopqrstuvwxyz1 ',
    });

    expect(result.ok).toBe(true);
  });

  it('lists each missing setting by name', () => {
    const result = readCloudinaryConfig({});

    expect(result).toEqual({
      ok: false,
      problems: [
        'CLOUDINARY_CLOUD_NAME is missing.',
        'CLOUDINARY_API_KEY is missing.',
        'CLOUDINARY_API_SECRET is missing.',
      ],
    });
  });

  it('treats empty values as missing', () => {
    const result = readCloudinaryConfig({ ...valid, CLOUDINARY_API_KEY: '   ' });

    expect(result).toEqual({
      ok: false,
      problems: ['CLOUDINARY_API_KEY is missing.'],
    });
  });

  it('rejects an API key that contains anything but digits', () => {
    const result = readCloudinaryConfig({ ...valid, CLOUDINARY_API_KEY: '12345abc6789012' });

    expect(result.ok).toBe(false);
  });

  it('rejects a secret that is too short', () => {
    const result = readCloudinaryConfig({ ...valid, CLOUDINARY_API_SECRET: 'short' });

    expect(result.ok).toBe(false);
  });

  it('rejects a secret that contains spaces', () => {
    const result = readCloudinaryConfig({
      ...valid,
      CLOUDINARY_API_SECRET: 'a secret with spaces in it',
    });

    expect(result.ok).toBe(false);
  });

  it('never puts a value inside a problem message', () => {
    const result = readCloudinaryConfig({
      CLOUDINARY_CLOUD_NAME: 'bad cloud name',
      CLOUDINARY_API_KEY: 'not-digits-secret-key',
      CLOUDINARY_API_SECRET: 'very secret value with spaces',
    });

    expect(result.ok).toBe(false);
    const text = JSON.stringify(result);
    expect(text).not.toContain('bad cloud');
    expect(text).not.toContain('not-digits');
    expect(text).not.toContain('very secret');
  });
});