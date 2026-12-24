import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import type { PasswordService } from '../ports/password-service.port';

@Injectable()
export class Argon2PasswordService implements PasswordService {
  async hash(password: string): Promise<string> {
    // Stryker disable next-line ObjectLiteral: options égales aux valeurs par défaut d'argon2, écrites pour ne pas suivre un changement de ces défauts
    return await argon2.hash(password, {
      type: argon2.argon2id, // Variante hybride (recommandée)
      timeCost: 3, // Nombre d'itérations
      memoryCost: 65536, // 64 MB de mémoire
      parallelism: 4, // 4 threads parallèles
    });
  }

  async verify(storedHash: string, suppliedPassword: string): Promise<boolean> {
    try {
      return await argon2.verify(storedHash, suppliedPassword);
    } catch {
      return false;
    }
  }
}
