import { Injectable } from '@nestjs/common';
import { UsersService } from '../users/users.service';
import type { RegisterDto } from './dto/register.dto';
import { PasswordService } from './password.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwordService: PasswordService,
  ) {}

  async register(dto: RegisterDto) {
    this.passwordService.assertPasswordsMatch(
      dto.password,
      dto.confirmPassword,
    );

    const hashedPassword = await this.passwordService.hash(dto.password);

    return this.users.create({
      email: dto.email,
      nickname: dto.nickname,
      passwordHash: hashedPassword,
    });
  }
}
