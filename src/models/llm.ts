/**
 * LLM Abstraction Layer
 * Supports swapping between different LLM providers
 */

import Anthropic from '@anthropic-ai/sdk';

// ============================================================================
// TYPES
// ============================================================================

export interface LLMConfig {
  provider: 'anthropic' | 'openai' | 'local' | 'ollama';
  model: string;
  apiKey?: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMResponse {
  content: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
  };
  model: string;
}

export interface LLMProvider {
  generate(messages: LLMMessage[], options?: GenerateOptions): Promise<LLMResponse>;
  generateJSON<T>(messages: LLMMessage[], options?: GenerateOptions): Promise<T>;
}

export interface GenerateOptions {
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
}

// ============================================================================
// ANTHROPIC PROVIDER
// ============================================================================

export class AnthropicProvider implements LLMProvider {
  private client: Anthropic;
  private model: string;
  private defaultMaxTokens: number;
  private defaultTemperature: number;

  constructor(config: LLMConfig) {
    this.client = new Anthropic({
      apiKey: config.apiKey || process.env.ANTHROPIC_API_KEY,
    });
    this.model = config.model;
    this.defaultMaxTokens = config.maxTokens || 8192;
    this.defaultTemperature = config.temperature || 0.7;
  }

  async generate(messages: LLMMessage[], options?: GenerateOptions): Promise<LLMResponse> {
    // Separate system message from conversation
    const systemMessage = messages.find(m => m.role === 'system')?.content || '';
    const conversationMessages = messages
      .filter(m => m.role !== 'system')
      .map(m => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: options?.maxTokens || this.defaultMaxTokens,
      temperature: options?.temperature ?? this.defaultTemperature,
      system: systemMessage,
      messages: conversationMessages,
    });

    const textContent = response.content.find(c => c.type === 'text');
    
    return {
      content: textContent?.text || '',
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      },
      model: this.model,
    };
  }

  async generateJSON<T>(messages: LLMMessage[], options?: GenerateOptions): Promise<T> {
    // Add JSON instruction to the last user message
    const modifiedMessages = [...messages];
    const lastUserIdx = modifiedMessages.map((m, i) => m.role === 'user' ? i : -1).filter(i => i !== -1).pop() ?? -1;
    
    if (lastUserIdx !== -1) {
      modifiedMessages[lastUserIdx] = {
        ...modifiedMessages[lastUserIdx],
        content: modifiedMessages[lastUserIdx].content + '\n\nRespond ONLY with valid JSON. No markdown, no explanations.',
      };
    }

    const response = await this.generate(modifiedMessages, options);
    
    // Extract JSON from response (handle potential markdown wrapping)
    let jsonStr = response.content.trim();
    
    // Remove markdown code blocks if present
    if (jsonStr.startsWith('```json')) {
      jsonStr = jsonStr.slice(7);
    } else if (jsonStr.startsWith('```')) {
      jsonStr = jsonStr.slice(3);
    }
    if (jsonStr.endsWith('```')) {
      jsonStr = jsonStr.slice(0, -3);
    }
    
    return JSON.parse(jsonStr.trim()) as T;
  }
}

// ============================================================================
// OPENAI-COMPATIBLE PROVIDER (OpenAI, Local, Ollama, etc.)
// ============================================================================

export class OpenAICompatibleProvider implements LLMProvider {
  private baseUrl: string;
  private apiKey: string;
  private model: string;
  private defaultMaxTokens: number;
  private defaultTemperature: number;

  constructor(config: LLMConfig) {
    this.baseUrl = config.baseUrl || 'https://api.openai.com/v1';
    
    // Pick the right API key based on the base URL
    if (config.apiKey) {
      this.apiKey = config.apiKey;
    } else if (this.baseUrl.includes('openrouter.ai')) {
      this.apiKey = process.env.OPENROUTER_API_KEY || '';
    } else {
      this.apiKey = process.env.OPENAI_API_KEY || '';
    }
    
    this.model = config.model;
    this.defaultMaxTokens = config.maxTokens || 8192;
    this.defaultTemperature = config.temperature || 0.7;
  }

  async generate(messages: LLMMessage[], options?: GenerateOptions): Promise<LLMResponse> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        messages: messages.map(m => ({ role: m.role, content: m.content })),
        max_tokens: options?.maxTokens || this.defaultMaxTokens,
        temperature: options?.temperature ?? this.defaultTemperature,
        ...(options?.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
    });

    if (!response.ok) {
      throw new Error(`LLM request failed: ${response.statusText}`);
    }

    const data = await response.json() as {
      choices: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens: number; completion_tokens: number };
    };
    
    return {
      content: data.choices[0]?.message?.content || '',
      usage: data.usage ? {
        inputTokens: data.usage.prompt_tokens,
        outputTokens: data.usage.completion_tokens,
      } : undefined,
      model: this.model,
    };
  }

  async generateJSON<T>(messages: LLMMessage[], options?: GenerateOptions): Promise<T> {
    const response = await this.generate(messages, { ...options, jsonMode: true });
    
    let jsonStr = response.content.trim();
    if (jsonStr.startsWith('```json')) jsonStr = jsonStr.slice(7);
    else if (jsonStr.startsWith('```')) jsonStr = jsonStr.slice(3);
    if (jsonStr.endsWith('```')) jsonStr = jsonStr.slice(0, -3);
    
    return JSON.parse(jsonStr.trim()) as T;
  }
}

// ============================================================================
// FACTORY
// ============================================================================

export function createLLMProvider(config: LLMConfig): LLMProvider {
  switch (config.provider) {
    case 'anthropic':
      return new AnthropicProvider(config);
    case 'openai':
    case 'local':
    case 'ollama':
      return new OpenAICompatibleProvider(config);
    default:
      throw new Error(`Unknown LLM provider: ${config.provider}`);
  }
}

// ============================================================================
// PRESET CONFIGURATIONS
// ============================================================================

export const LLM_PRESETS = {
  // Anthropic models (direct)
  'claude-haiku': {
    provider: 'anthropic' as const,
    model: 'claude-3-5-haiku-20241022',
    temperature: 0.7,
    maxTokens: 8192,
  },
  'claude-sonnet': {
    provider: 'anthropic' as const,
    model: 'claude-sonnet-4-20250514',
    temperature: 0.7,
    maxTokens: 8192,
  },
  'claude-opus': {
    provider: 'anthropic' as const,
    model: 'claude-opus-4-20250514',
    temperature: 0.7,
    maxTokens: 8192,
  },
  
  // OpenRouter models (uses OPENROUTER_API_KEY)
  'openrouter-haiku': {
    provider: 'openai' as const,
    model: 'anthropic/claude-3-5-haiku',
    baseUrl: 'https://openrouter.ai/api/v1',
    temperature: 0.7,
    maxTokens: 8192,
  },
  'openrouter-sonnet': {
    provider: 'openai' as const,
    model: 'anthropic/claude-sonnet-4',
    baseUrl: 'https://openrouter.ai/api/v1',
    temperature: 0.7,
    maxTokens: 8192,
  },
  'openrouter-gpt4o-mini': {
    provider: 'openai' as const,
    model: 'openai/gpt-4o-mini',
    baseUrl: 'https://openrouter.ai/api/v1',
    temperature: 0.7,
    maxTokens: 8192,
  },
  
  // OpenAI models (direct)
  'gpt-4o-mini': {
    provider: 'openai' as const,
    model: 'gpt-4o-mini',
    temperature: 0.7,
    maxTokens: 8192,
  },
  'gpt-4o': {
    provider: 'openai' as const,
    model: 'gpt-4o',
    temperature: 0.7,
    maxTokens: 8192,
  },
  
  // Local/Ollama
  'qwen-72b': {
    provider: 'ollama' as const,
    model: 'qwen2.5:72b',
    baseUrl: 'http://localhost:11434/v1',
    temperature: 0.7,
    maxTokens: 8192,
  },
  'llama-70b': {
    provider: 'ollama' as const,
    model: 'llama3.3:70b',
    baseUrl: 'http://localhost:11434/v1',
    temperature: 0.7,
    maxTokens: 8192,
  },
} as const;
