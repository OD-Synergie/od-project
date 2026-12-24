import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/client';

export function createClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl }),
  });
}

export type Db = PrismaClient;
