import { Injectable, Module } from '@nestjs/common';
import { Database, DatabaseModule } from './database';

@Injectable()
export class Users {
  constructor(private readonly db: Database) {}

  credentials(email: string) {
    return this.db.user.findUnique({
      where: { email },
      select: { id: true, email: true, passwordHash: true, disabledAt: true },
    });
  }
}

@Module({ imports: [DatabaseModule], providers: [Users], exports: [Users] })
export class UsersModule {}
