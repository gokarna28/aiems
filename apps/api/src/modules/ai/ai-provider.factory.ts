import { BadRequestException, Injectable } from '@nestjs/common';
import type { AiProviderId } from '@aiem/types';
import type { AiProvider, AiProviderMetadata } from './ai-provider.interface';
import { GeminiProvider } from './providers/gemini.provider';

/**
 * Provider registry. Add a new provider by implementing AiProvider and
 * registering it here. No other module needs to change.
 */
@Injectable()
export class AiProviderFactory {
  private readonly providers = new Map<AiProviderId, AiProvider>();

  constructor() {
    this.register(new GeminiProvider());
  }

  register(provider: AiProvider): void {
    if (this.providers.has(provider.id)) {
      throw new Error(`AI provider already registered: ${provider.id}`);
    }
    this.providers.set(provider.id, provider);
  }

  has(id: string): id is AiProviderId {
    return this.providers.has(id as AiProviderId);
  }

  get(id: AiProviderId): AiProvider {
    const provider = this.providers.get(id);
    if (!provider) {
      throw new BadRequestException(`Unsupported AI provider: ${id}`);
    }
    return provider;
  }

  listMetadata(): AiProviderMetadata[] {
    return Array.from(this.providers.values()).map((provider) => ({
      id: provider.id,
      displayName: provider.displayName,
      capabilities: provider.capabilities,
    }));
  }
}
