import { ApiProperty } from '@nestjs/swagger';

export class AuthenticatedUser {
  @ApiProperty({ type: 'integer', example: 1 })
  id!: number;

  @ApiProperty({ format: 'email', example: 'player@example.com' })
  email!: string;

  @ApiProperty({ example: 'Vortex' })
  nickname!: string;
}
