import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/** Single shared database client. All queries go through Prisma (parameterized, SQL-injection safe). */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit(): Promise<void> {
    await this.$connect();
    // SQLite: wait up to 5 s when another writer holds the lock; WAL lets reads run during writes.
    await this.$queryRaw`PRAGMA busy_timeout = 5000`;
    await this.$queryRaw`PRAGMA journal_mode = WAL`;
    // Every confirmed change reaches the disk before the app goes on (a power cut cannot lose a sale that was already registered).
    await this.$executeRaw`PRAGMA synchronous = FULL`;
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
