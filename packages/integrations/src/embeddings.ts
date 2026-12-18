import { GoogleGenAI } from '@google/genai';

export const EMBEDDING_DIMENSIONS = 256;

export interface EmbedOptions {
  taskType?: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';
}

export interface EmbeddingProvider {
  readonly name: string;
  embed(texts: string[], options?: EmbedOptions): Promise<number[][]>;
}

function fnv1aHash(token: string, seed = 2166136261): number {
  let hash = seed;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function normalizeVector(vec: number[]): number[] {
  let sumSq = 0;
  for (const val of vec) {
    sumSq += val * val;
  }
  if (sumSq === 0) {
    const fallback = [...vec];
    fallback[0] = 1;
    return fallback;
  }
  const norm = Math.sqrt(sumSq);
  return vec.map((val) => Number((val / norm).toFixed(6)));
}

/**
 * Deterministic 256-dimension feature-hashed embedding provider for offline/test execution.
 */
export class DeterministicLocalEmbeddingProvider implements EmbeddingProvider {
  public readonly name = 'local_deterministic';

  public async embed(texts: string[], _options?: EmbedOptions): Promise<number[][]> {
    return texts.map((text) => {
      const vec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
      const tokens = text
        .toLowerCase()
        .split(/[^a-z0-9_-]+/)
        .filter((t) => t.length >= 2);

      for (const token of tokens) {
        const idx = fnv1aHash(token) % EMBEDDING_DIMENSIONS;
        const sign = (fnv1aHash(token, 97) & 1) === 0 ? 1 : -1;
        vec[idx] = (vec[idx] ?? 0) + sign;

        if (token.length >= 4) {
          for (let i = 0; i <= token.length - 3; i++) {
            const tri = token.slice(i, i + 3);
            const triIdx = fnv1aHash(tri, 31) % EMBEDDING_DIMENSIONS;
            vec[triIdx] = (vec[triIdx] ?? 0) + 0.5;
          }
        }
      }

      return normalizeVector(vec);
    });
  }
}

export interface GeminiEmbeddingClientLike {
  models: {
    embedContent: (params: {
      model: string;
      contents: string[];
      config?: {
        outputDimensionality?: number;
        taskType?: string;
      };
    }) => Promise<{
      embeddings?: Array<{ values?: number[] }>;
    }>;
  };
}

/**
 * Official Google Gemini embeddings provider (`gemini-embedding-001` with 256-dim MRL truncation).
 */
export class GeminiEmbeddingProvider implements EmbeddingProvider {
  public readonly name = 'gemini';
  private readonly client: GeminiEmbeddingClientLike;
  private readonly model: string;

  constructor(options: { apiKey: string; model?: string; client?: GeminiEmbeddingClientLike }) {
    this.model =
      options.model && options.model.trim().length > 0 ? options.model : 'gemini-embedding-001';
    this.client = options.client ?? new GoogleGenAI({ apiKey: options.apiKey });
  }

  public async embed(texts: string[], options?: EmbedOptions): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }

    const response = await this.client.models.embedContent({
      model: this.model,
      contents: texts,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
        taskType: options?.taskType ?? 'RETRIEVAL_DOCUMENT',
      },
    });

    if (!Array.isArray(response.embeddings) || response.embeddings.length === 0) {
      throw new Error('Gemini embedding provider returned empty embeddings');
    }

    return response.embeddings.map((entry) => {
      const values = Array.isArray(entry.values) ? entry.values : [];
      if (values.length === 0) {
        throw new Error('Gemini embedding entry missing values');
      }
      return normalizeVector(values.slice(0, EMBEDDING_DIMENSIONS));
    });
  }
}

/**
 * Real OpenAI-compatible embeddings provider using standard /v1/embeddings endpoint.
 */
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  public readonly name = 'openai';

  constructor(
    private readonly options: {
      apiKey: string;
      model?: string;
      baseUrl?: string;
      timeoutMs?: number;
    },
  ) {}

  public async embed(texts: string[], _options?: EmbedOptions): Promise<number[][]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 15000);
    const baseUrl = (this.options.baseUrl ?? 'https://api.openai.com/v1').replace(/\/+$/, '');

    try {
      const response = await fetch(`${baseUrl}/embeddings`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({
          model: this.options.model ?? 'text-embedding-3-small',
          dimensions: EMBEDDING_DIMENSIONS,
          input: texts,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Embedding provider failed with status ${response.status}`);
      }

      const json = (await response.json()) as {
        data?: Array<{ embedding: number[] }>;
      };
      if (!Array.isArray(json.data)) {
        throw new Error('Invalid embedding provider response');
      }
      return json.data.map((item) =>
        normalizeVector(item.embedding.slice(0, EMBEDDING_DIMENSIONS)),
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

export interface ResolveEmbeddingProviderConfig {
  EMBEDDING_PROVIDER?: string;
  EMBEDDING_MODEL?: string;
  LLM_PROVIDER?: string;
  LLM_API_KEY?: string;
  GEMINI_API_KEY?: string;
}

/**
 * Resolves the active EmbeddingProvider from environment configuration.
 * Prefers Gemini (`gemini-embedding-001`) or OpenAI when keys are present; defaults to local deterministic embeddings.
 */
export function resolveEmbeddingProvider(
  config: ResolveEmbeddingProviderConfig,
): EmbeddingProvider {
  const explicitProvider = config.EMBEDDING_PROVIDER?.trim().toLowerCase();
  const llmProvider = config.LLM_PROVIDER?.trim().toLowerCase();
  const target =
    explicitProvider && explicitProvider.length > 0
      ? explicitProvider
      : llmProvider === 'gemini' || llmProvider === 'openai'
        ? llmProvider
        : 'local_deterministic';

  const geminiKey = config.GEMINI_API_KEY || config.LLM_API_KEY;
  if (target === 'gemini' && geminiKey) {
    return new GeminiEmbeddingProvider({
      apiKey: geminiKey,
      model: config.EMBEDDING_MODEL,
    });
  }

  if (target === 'openai' && config.LLM_API_KEY) {
    return new OpenAIEmbeddingProvider({
      apiKey: config.LLM_API_KEY,
      model: config.EMBEDDING_MODEL || undefined,
    });
  }

  return new DeterministicLocalEmbeddingProvider();
}

/**
 * Formats an embedding array into pgvector textual literal syntax (`[0.1,0.2,...]`).
 */
export function formatPgVector(vector: number[]): string {
  return `[${vector.join(',')}]`;
}
