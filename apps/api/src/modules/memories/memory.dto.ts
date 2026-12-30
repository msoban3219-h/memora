import type { MemoryListItemDto } from '@memora/shared';
import type { MemoryDoc, MemoryFields } from './memory.model.js';

/** Everything a list needs. Content is left out because it can be large. */
export const LIST_FIELDS =
  'type title description excerpt category tags collectionIds status processingError sourceUrl siteName isFavorite archivedAt deletedAt createdAt updatedAt contentEditedAt';

type Listed = Pick<
  MemoryFields,
  | 'type'
  | 'title'
  | 'description'
  | 'excerpt'
  | 'category'
  | 'tags'
  | 'collectionIds'
  | 'status'
  | 'processingError'
  | 'sourceUrl'
  | 'siteName'
  | 'isFavorite'
  | 'archivedAt'
  | 'deletedAt'
  | 'createdAt'
  | 'updatedAt'
>;

export function toListItem(
  memory: MemoryDoc | (Listed & { _id: { toString(): string } }),
): MemoryListItemDto {
  return {
    id: memory._id.toString(),
    type: memory.type,
    title: memory.title,
    description: memory.description,
    excerpt: memory.excerpt,
    category: memory.category,
    tags: [...memory.tags],
    collectionIds: memory.collectionIds.map(String),
    status: memory.status,
    processingError: memory.processingError,
    sourceUrl: memory.sourceUrl,
    siteName: memory.siteName,
    isFavorite: memory.isFavorite,
    isArchived: Boolean(memory.archivedAt),
    deletedAt: memory.deletedAt?.toISOString() ?? null,
    createdAt: memory.createdAt.toISOString(),
    updatedAt: memory.updatedAt.toISOString(),
  };
}
