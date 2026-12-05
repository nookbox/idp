import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { AuthController } from './controllers/auth.controller';
import { AuthManager } from './managers/auth.manager';
import { SessionManager } from './managers/session.manager';
import { SessionsRepository } from './repositories/sessions.repository';
import { AuthService } from './services/auth.service';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [AuthService, AuthManager, SessionManager, SessionsRepository],
  exports: [SessionManager],
})
export class AuthModule {}
