import {
  AiProvider,
  AiProviderMetadata,
  type AiProviderId,
} from './ai-provider.interface';

import { GeminiProvider } from './providers/gemini.provider';

type AiProviderFactory = {
  readonly create: (providerId: AiProviderId) => AiProvider | undefined;
};

export const AiProviderFactory: AiProviderFactory = {
  create: (providerId: 'gemini') => {
    return new GeminiProvider({});
  },
};
