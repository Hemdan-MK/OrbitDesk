export interface TextChunk {
  chunkIndex: number;
  content: string;
  sectionTitle?: string;
}

export interface ChunkOptions {
  maxChars?: number;
  overlapChars?: number;
  sectionTitle?: string;
}

/**
 * Splits normalized document or issue text into overlapping deterministic chunks.
 */
export function chunkText(text: string, options: ChunkOptions = {}): TextChunk[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [];
  }

  const maxChars = Math.max(100, options.maxChars ?? 600);
  const overlapChars = Math.min(Math.floor(maxChars / 2), Math.max(0, options.overlapChars ?? 80));

  if (normalized.length <= maxChars) {
    return [
      {
        chunkIndex: 0,
        content: normalized,
        ...(options.sectionTitle ? { sectionTitle: options.sectionTitle } : {}),
      },
    ];
  }

  const chunks: TextChunk[] = [];
  let start = 0;
  let index = 0;

  while (start < normalized.length) {
    const end = Math.min(normalized.length, start + maxChars);
    const slice = normalized.slice(start, end).trim();
    if (slice.length > 0) {
      chunks.push({
        chunkIndex: index++,
        content: slice,
        ...(options.sectionTitle ? { sectionTitle: options.sectionTitle } : {}),
      });
    }
    if (end >= normalized.length) {
      break;
    }
    start = Math.max(start + 1, end - overlapChars);
  }

  return chunks;
}
