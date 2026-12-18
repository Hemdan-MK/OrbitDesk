export { chunkText, type ChunkOptions, type TextChunk } from './chunking.js';
export {
  DeterministicLocalEmbeddingProvider,
  EMBEDDING_DIMENSIONS,
  GEMINI_EMBED_BATCH_SIZE,
  GeminiEmbeddingProvider,
  OpenAIEmbeddingProvider,
  formatPgVector,
  resolveEmbeddingProvider,
  type EmbedOptions,
  type EmbeddingProvider,
  type GeminiEmbeddingClientLike,
  type ResolveEmbeddingProviderConfig,
} from './embeddings.js';
export {
  GitHubClient,
  normalizeGitHubPullRequest,
  normalizeGitHubRepository,
  type GitHubAuthConfig,
  type GitHubPullRequest,
  type GitHubRepository,
  type GitHubUser,
} from './github.js';
export {
  GoogleDriveClient,
  normalizeDriveFile,
  type GoogleDriveAuthConfig,
  type GoogleDriveFile,
  type GoogleDriveUser,
} from './google-drive.js';
export {
  JiraClient,
  createPkcePair,
  normalizeJiraIssue,
  type JiraAuthConfig,
  type JiraRawIssue,
  type JiraUserProfile,
  type NormalizedExternalItem,
  type PkcePair,
} from './jira.js';
export {
  buildUserPrincipals,
  retrieveAuthorizedContext,
  type RetrieveContextOptions,
  type RetrievedPassage,
} from './retrieval.js';
export {
  SlackClient,
  normalizeSlackChannel,
  type SlackAuthConfig,
  type SlackAuthTestResult,
  type SlackChannel,
  type SlackMessage,
} from './slack.js';
export { assertSafeExternalUrl, type SsrfValidationOptions } from './ssrf.js';
export {
  S3ObjectStorageClient,
  type ObjectStorageClient,
  type S3ObjectStorageOptions,
} from './storage.js';
export {
  syncDueConnections,
  syncIntegrationConnection,
  upsertNormalizedItems,
  type StoredIntegrationConnection,
  type SyncConnectionResult,
  type SyncDueConnectionsResult,
  type UpsertNormalizedItemsResult,
} from './sync.js';
