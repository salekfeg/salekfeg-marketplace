import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegisterDto } from './register.dto.js';

const valid = {
  email: 'ada@example.com',
  password: 'a-long-enough-password',
  firstName: 'Ada',
  lastName: 'Obi',
};

// Runs the same rules as the real validation pipe in main.ts.
async function check(input: Record<string, unknown>) {
  const dto = plainToInstance(RegisterDto, input);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, fields: errors.map((error) => error.property) };
}

describe('RegisterDto', () => {
  it('accepts a valid registration without a phone number', async () => {
    const { fields } = await check(valid);

    expect(fields).toEqual([]);
  });

  it('accepts a valid phone number', async () => {
    const { fields } = await check({ ...valid, phone: '+44 7700 900123' });

    expect(fields).toEqual([]);
  });

  it('trims and lowercases the email', async () => {
    const { dto, fields } = await check({
      ...valid,
      email: '  Ada@Example.COM ',
    });

    expect(fields).toEqual([]);
    expect(dto.email).toBe('ada@example.com');
  });

  it('keeps the password exactly as typed', async () => {
    const { dto, fields } = await check({
      ...valid,
      password: '  spaces  kept  ',
    });

    expect(fields).toEqual([]);
    expect(dto.password).toBe('  spaces  kept  ');
  });

  it('rejects privileged fields such as role, status and emailVerifiedAt', async () => {
    const { fields } = await check({
      ...valid,
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerifiedAt: '2026-01-01T00:00:00.000Z',
    });

    expect(fields).toEqual(
      expect.arrayContaining(['role', 'status', 'emailVerifiedAt']),
    );
  });

  it('rejects a password shorter than 10 characters', async () => {
    const { fields } = await check({ ...valid, password: '123456789' });

    expect(fields).toContain('password');
  });

  it('rejects a password longer than 128 characters', async () => {
    const { fields } = await check({ ...valid, password: 'a'.repeat(129) });

    expect(fields).toContain('password');
  });

  it('rejects an invalid email', async () => {
    const { fields } = await check({ ...valid, email: 'not-an-email' });

    expect(fields).toContain('email');
  });

  it('rejects a missing first name', async () => {
    const { firstName, ...withoutFirstName } = valid;
    void firstName;

    const { fields } = await check(withoutFirstName);

    expect(fields).toContain('firstName');
  });

  it('rejects an invalid phone number', async () => {
    const { fields } = await check({ ...valid, phone: 'call me maybe' });

    expect(fields).toContain('phone');
  });
});
