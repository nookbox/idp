import { Injectable } from '@nestjs/common';
import {
  normalizeEmail,
  UsersManager,
} from '../../users/managers/users.manager';
import { LoginBodyDto } from '../dto/login.dto';
import { SignupBodyDto } from '../dto/signup.dto';
import { AuthManager } from '../managers/auth.manager';
import { IssuedSession } from '../types/auth.types';

@Injectable()
export class AuthService {
  constructor(
    private readonly authManager: AuthManager,
    private readonly usersManager: UsersManager,
  ) {}

  // 가입만 한다 (세션은 안 만듦 — web 이 이어서 /login 을 부른다)
  async signup(body: SignupBodyDto): Promise<{ id: string }> {
    const passwordHash = await this.authManager.hashPassword(body.password);
    const created = await this.usersManager.createUser({
      name: body.name.trim(),
      email: normalizeEmail(body.email),
      passwordHash,
    });
    return { id: created.id };
  }

  async login(body: LoginBodyDto): Promise<IssuedSession> {
    const found = await this.authManager.verifyCredentials(
      normalizeEmail(body.email),
      body.password,
    );
    return this.authManager.createSession(found.id);
  }
}
