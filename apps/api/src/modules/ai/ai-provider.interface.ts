import type {
  AiConnectionTestResult,
  AiGenerationRequest,
  AiGenerationResult,
  AiMessage,
  AiModelInfo,
  AiProviderCapabilities,
  AiProviderId,
} from '@aiem/types';

export { AiProviderError } from '@aiem/types';
export type {
  AiConnectionTestResult,
  AiConnectionTestStage,
  AiGenerationRequest,
  AiGenerationResult,
  AiMessage,
  AiMessageContent,
  AiMessageRole,
  AiModelInfo,
  AiProviderCapabilities,
  AiProviderErrorCode,
  AiProviderId,
  AiProviderMetadata,
  AiToolCall,
  AiToolDeclaration,
  AiUsageMetadata,
} from '@aiem/types';

/**
 * Provider contract for the API. All shared AI data types live in @aiem/types.
 */
export interface AiProvider {
  readonly id: AiProviderId;
  readonly displayName: string;
  readonly capabilities: AiProviderCapabilities;

  listModels(apiKey: string): Promise<AiModelInfo[]>;
  validateModel(apiKey: string, model: string): Promise<AiModelInfo>;
  testConnection(apiKey: string, model: string): Promise<AiConnectionTestResult>;
  generate(
    apiKey: string,
    request: AiGenerationRequest,
    history?: AiMessage[] | null,
  ): Promise<AiGenerationResult>;
}
