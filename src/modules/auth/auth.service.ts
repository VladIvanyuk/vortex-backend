import { Injectable, NotImplementedException } from '@nestjs/common';
import { UsersService } from '../users/users.service';
import type { RegisterDto } from './dto/register.dto';

@Injectable()
export class AuthService {
  constructor(private readonly users: UsersService) {}

  register(dto: RegisterDto): never {
    // Временная заглушка до подключения создания аккаунта.
    void dto;
    throw new NotImplementedException('Создание аккаунта пока не подключено');
  }
}
