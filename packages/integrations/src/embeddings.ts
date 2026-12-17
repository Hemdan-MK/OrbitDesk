export const EMBEDDING_DIMENSIONS = 256;

export interface EmbeddingProvider {
  readonly name: string;
  embed(texts: string[]): Promise<number[][]>;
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

  public async embed(texts: string[]): Promise<number[][]> {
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

  public async embed(texts: string[]): Promise<number[][]> {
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

/**
 * Formats an embedding array into pgvector textual literal syntax (`[0.1,0.2,...]`).
 */
export function formatPgVector(vector: number[]): string {
  return `[${vector.join(',')}]`;
}
