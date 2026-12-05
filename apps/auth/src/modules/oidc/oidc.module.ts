import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';
import { OidcController } from './controllers/oidc.controller';
import { OidcManager } from './managers/oidc.manager';
import { OidcReader } from './readers/oidc.reader';
import { OidcRepository } from './repositories/oidc.repository';
import { OidcService } from './services/oidc.service';

@Global()
@Module({
  imports: [UsersModule, AuthModule],
  controllers: [OidcController],
  providers: [OidcService, OidcManager, OidcReader, OidcRepository],
})
export class OidcModule {}
