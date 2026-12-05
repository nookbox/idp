import { Module } from '@nestjs/common';
import { UsersManager } from './managers/users.manager';
import { UsersReader } from './readers/users.reader';
import { UsersRepository } from './repositories/users.repository';

@Module({
  providers: [UsersReader, UsersManager, UsersRepository],
  exports: [UsersReader, UsersManager],
})
export class UsersModule {}
