import { DomainError } from "@stylenome/errors";

export interface AIProvider {
  readonly id: string;
  readonly capabilities: {
    text: boolean;
    vision: boolean;
    embeddings: boolean;
    structuredOutput: boolean;
  };
  generate(input: {
    prompt: string;
    system?: string;
    /** Pictures for a model that can see. */
    images?: { mime: string; data: Uint8Array }[];
    maxTokens?: number;
    signal?: AbortSignal;
  }): Promise<{ text: string }>;
}

export const disabledAI: AIProvider = {
  id: "disabled",
  capabilities: {
    text: false,
    vision: false,
    embeddings: false,
    structuredOutput: false,
  },
  async generate() {
    throw new DomainError("AI_DISABLED", "AI generation is disabled.", 503);
  },
};
