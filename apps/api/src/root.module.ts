import { type DynamicModule, Module } from '@nestjs/common';
import { AppModule } from './app.module';
import type { Config } from './config';
import { InfrastructureModule } from './infrastructure.module';

@Module({})
export class RootModule {
  static forRoot(config: Config, service: string): DynamicModule {
    return {
      module: RootModule,
      imports: [InfrastructureModule.forRoot(config, service), AppModule],
    };
  }
}
