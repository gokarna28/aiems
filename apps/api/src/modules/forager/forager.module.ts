import { Module } from '@nestjs/common';
import { ForagerService } from './forager.service';

@Module({
  providers: [ForagerService],
  exports: [ForagerService],
})
export class ForagerModule {}
