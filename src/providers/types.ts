export interface ChatMessage {
  role: string;
  content: string | null;
  reasoning_content?: string;
  tool_calls?: {
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }[];
  tool_call_id?: string;
  name?: string;
}

export interface ChatTool {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
  reasoning_effort?: string;
  tools?: ChatTool[];
  tool_choice?: 'auto' | 'none' | 'required' | { type: 'function'; function: { name: string } };
  top_p?: number;
  frequency_penalty?: number;
  presence_penalty?: number;
  repetition_penalty?: number;
  seed?: number;
  stop?: string | string[];
  response_format?: { type: 'json_object' | 'text' };
  stream_options?: { include_usage?: boolean };
  logit_bias?: Record<string, number>;
}

export interface ChatResult {
  success: boolean;
  data?: {
    content: string | null;
    model: string;
    usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
    tool_calls?: ChatMessage['tool_calls'];
    reasoning_content?: string;
  };
  error?: string;
  status?: number;
  latency_ms: number;
  retryable?: boolean;
}

export interface EmbedRequest {
  model: string;
  input: string | string[];
  encoding_format?: 'float' | 'base64';
  dimensions?: number;
}

export interface EmbedResult {
  success: boolean;
  data?: {
    object: 'list';
    data: { object: 'embedding'; index: number; embedding: number[] }[];
    model: string;
    usage: { prompt_tokens: number; total_tokens: number };
  };
  error?: string;
  status?: number;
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
    audio?: string;
    web_search?: string;
    internal_reasoning?: string;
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
  default_parameters?: {
    temperature: number | null;
    top_p: number | null;
    top_k: number | null;
    frequency_penalty: number | null;
    presence_penalty: number | null;
    repetition_penalty: number | null;
  };
  knowledge_cutoff?: string | null;
  supported_voices?: null;
  expiration_date?: null;
  canonical_slug?: string;
}

export interface Provider {
  readonly name: string;
  chat?(req: ChatRequest): Promise<ChatResult>;
  chatStream?(req: ChatRequest): Promise<Response>;
  embed?(req: EmbedRequest): Promise<EmbedResult>;
  listModels?(): Promise<ModelInfo[]>;
}
