import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

// Argon2id is algorithm number 2 in this library.
const ARGON2ID = 2;

const HASH_OPTIONS = {
  algorithm: ARGON2ID,
  memoryCost: 19456, // about 19 MiB
  timeCost: 2,
  parallelism: 1,
} as const;

// All password hashing in the app goes through this one class.
@Injectable()
export class PasswordService {
  hash(password: string): Promise<string> {
    return hash(password, HASH_OPTIONS);
  }

  async verify(passwordHash: string, password: string): Promise<boolean> {
    try {
      return await verify(passwordHash, password);
    } catch {
      // A malformed stored hash must never crash the request or count as a match.
      return false;
    }
  }
}
