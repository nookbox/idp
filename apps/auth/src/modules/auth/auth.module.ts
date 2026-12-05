import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { AuthController } from './controllers/auth.controller';
import { OtpMailer } from './mailers/otp.mailer';
import { AuthManager } from './managers/auth.manager';
import { EmailVerificationManager } from './managers/email-verification.manager';
import { SessionManager } from './managers/session.manager';
import { EmailVerificationsRepository } from './repositories/email-verifications.repository';
import { SessionsRepository } from './repositories/sessions.repository';
import { AuthService } from './services/auth.service';

@Module({
  imports: [UsersModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthManager,
    SessionManager,
    EmailVerificationManager,
    SessionsRepository,
    EmailVerificationsRepository,
    OtpMailer,
  ],
  exports: [SessionManager],
})
export class AuthModule {}
