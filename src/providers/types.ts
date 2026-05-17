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
  context_length?: number;
  description?: string;
  architecture?: {
    modality?: string;
    input_modalities?: string[];
    output_modalities?: string[];
    tokenizer?: string;
  };
  capabilities?: {
    supports_reasoning?: boolean;
    supports_streaming?: boolean;
    supports_function_calling?: boolean;
    supports_json_mode?: boolean;
    supports_vision?: boolean;
  };
  pricing?: {
    prompt?: string;
    completion?: string;
    per_call?: string;
    image?: string;
    input_cache_read?: string;
    input_cache_write?: string;
  };
  top_provider?: {
    context_length?: number;
    max_completion_tokens?: number;
    is_moderated?: boolean;
  };
  per_request_limits?: { max_tokens?: number; max_prompt_tokens?: number } | null;
  supported_parameters?: string[];
}

export interface Provider {
  readonly name: string;
  chat(req: ChatRequest): Promise<ChatResult>;
  chatStream(req: ChatRequest): Promise<Response>;
  listModels(): Promise<ModelInfo[]>;
}
