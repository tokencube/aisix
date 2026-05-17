export interface ChatRequest {
  model: string;
  messages: { role: string; content: string }[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  reasoning_effort?: string;
}

export interface ChatResult {
  success: boolean;
  data?: {
    content: string;
    model: string;
    usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  };
  error?: string;
  latency_ms: number;
  retryable?: boolean;
}

export interface ModelInfo {
  id: string;
  name?: string;
  created?: number;
  owned_by?: string;
}

export interface Provider {
  readonly name: string;
  chat(req: ChatRequest): Promise<ChatResult>;
  chatStream(req: ChatRequest): Promise<Response>;
  listModels(): Promise<ModelInfo[]>;
}
