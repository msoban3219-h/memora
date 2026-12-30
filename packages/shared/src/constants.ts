export const APP_NAME = 'Memora';

export const MEMORY_TYPES = ['note', 'text', 'pdf', 'docx', 'image', 'url'] as const;
export const MEMORY_STATUSES = [
  'uploaded',
  'processing',
  'extracting_text',
  'generating_embeddings',
  'completed',
  'failed',
] as const;
export const ACTIVE_STATUSES: readonly MemoryStatus[] = [
  'uploaded',
  'processing',
  'extracting_text',
  'generating_embeddings',
];

export const SORTS = ['recent', 'updated', 'title'] as const;
export const SEARCH_MODES = ['hybrid', 'semantic', 'keyword'] as const;
export const THEMES = ['light', 'dark', 'system'] as const;
export const COLLECTION_COLORS = ['slate', 'teal', 'blue', 'violet', 'rose', 'amber'] as const;

export type MemoryType = (typeof MEMORY_TYPES)[number];
export type MemoryStatus = (typeof MEMORY_STATUSES)[number];

/** Types whose text the user writes. The text of other types is extracted from a source. */
export const EDITABLE_CONTENT_TYPES: readonly MemoryType[] = ['note', 'text'];

/** File extensions accepted by the uploader. The server also checks the real file signature. */
export const UPLOAD_ACCEPT: Record<string, string[]> = {
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
  'text/plain': ['.txt'],
  'text/markdown': ['.md'],
};
