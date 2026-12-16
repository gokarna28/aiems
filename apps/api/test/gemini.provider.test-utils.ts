export interface AiModelInfo {
  id: string;
  displayName: string;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
}


export function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function modelMetadata(
  firstMethod: string = 'generateContent',
  secondMethod: string = 'embedContent',
): Record<string, unknown> {
  return {
    name: 'models/gemini-2.0-flash',
    displayName: 'Gemini 2.0 Flash',
    supportedGenerationMethods: [firstMethod, secondMethod],
    inputTokenLimit: 128000,
    outputTokenLimit: 8192,
  };
}
