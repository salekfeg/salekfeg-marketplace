import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LoginDto } from './login.dto.js';

const valid = { email: 'ada@example.com', password: 'whatever-they-typed' };

// Runs the same rules as the real validation pipe in main.ts.
async function check(input: Record<string, unknown>) {
  const dto = plainToInstance(LoginDto, input);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, fields: errors.map((error) => error.property) };
}

describe('LoginDto', () => {
  it('accepts a valid login', async () => {
    const { fields } = await check(valid);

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

  it('rejects extra fields such as role', async () => {
    const { fields } = await check({ ...valid, role: 'ADMIN' });

    expect(fields).toContain('role');
  });

  it('rejects an empty password', async () => {
    const { fields } = await check({ ...valid, password: '' });

    expect(fields).toContain('password');
  });

  it('rejects a password longer than 128 characters', async () => {
    const { fields } = await check({ ...valid, password: 'a'.repeat(129) });

    expect(fields).toContain('password');
  });
});
