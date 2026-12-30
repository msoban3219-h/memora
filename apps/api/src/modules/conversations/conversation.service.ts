import type { Types } from 'mongoose';
import {
  splitAnswer,
  type AskEvent,
  type CitationDto,
  type ConversationDto,
  type CreateConversationInput,
  type MessageDto,
} from '@memora/shared';
import { requireAi } from '../../ai/access.js';
import {
  ANSWER_RULES,
  NOT_FOUND_ANSWER,
  buildPrompt,
  checkCitations,
  planQuestion,
  retrieve,
  type Source,
} from '../../ai/rag.js';
import type { ChatTurn } from '../../ai/provider.js';
import { logger } from '../../config/logger.js';
import { transaction } from '../../config/database.js';
import { afterCursor, encodeCursor } from '../../utils/cursor.js';
import { AppError, notFound, unprocessable } from '../../utils/errors.js';
import { Page } from '../../utils/route.js';
import { excerpt } from '../../utils/text.js';
import { getOwnedCollection } from '../collections/collection.service.js';
import { Memory } from '../memories/memory.model.js';
import { recordUsage } from '../usage/usage.model.js';
import {
  Conversation,
  Message,
  type CitationFields,
  type ConversationFields,
  type MessageFields,
} from './conversation.model.js';

const NEW_TITLE = 'New conversation';
const HISTORY_TURNS = 6;

const toConversation = (item: ConversationFields & { id?: string }): ConversationDto => ({
  id: item.id ?? '',
  title: item.title,
  collectionId: item.collectionId?.toString() ?? null,
  memoryIds: item.memoryIds.map(String),
  lastMessageAt: item.lastMessageAt.toISOString(),
});
const toCitation = (item: CitationFields): CitationDto => ({
  label: item.label,
  memoryId: item.memoryId.toString(),
  title: item.title,
  page: item.page ?? null,
  heading: item.heading ?? null,
  quote: item.quote,
});
const toMessage = (item: MessageFields & { id?: string }): MessageDto => ({
  id: item.id ?? '',
  role: item.role,
  content: item.content,
  status: item.status,
  grounded: item.grounded,
  citations: item.citations.map(toCitation),
  createdAt: item.createdAt.toISOString(),
});
const fromSource = (source: Source): CitationFields => ({
  label: source.label,
  memoryId: source.memoryId,
  chunkId: source.chunkId,
  title: source.title,
  page: source.page,
  heading: source.heading,
  quote: excerpt(source.text, 280),
});

async function getOwned(userId: string, id: string) {
  const conversation = await Conversation.findOne({ _id: id, userId });
  if (!conversation) throw notFound('Conversation');
  return conversation;
}

export async function listConversations(userId: string, limit: number, cursor?: string) {
  const rows = await Conversation.find({
    userId,
    ...(cursor ? { $and: [afterCursor('lastMessageAt', cursor, -1)] } : {}),
  })
    .sort({ lastMessageAt: -1, _id: -1 })
    .limit(limit + 1);
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return new Page(
    items.map(toConversation),
    rows.length > limit && last ? encodeCursor(last.lastMessageAt, last._id) : null,
  );
}

export async function createConversation(
  userId: string,
  input: CreateConversationInput,
): Promise<ConversationDto> {
  if (input.collectionId) await getOwnedCollection(userId, input.collectionId);
  const memoryIds = [...new Set(input.memoryIds ?? [])];
  if (
    memoryIds.length &&
    (await Memory.countDocuments({ userId, _id: { $in: memoryIds }, deletedAt: null })) !== memoryIds.length
  ) {
    throw unprocessable('One of the memories does not exist', 'memoryIds');
  }
  return toConversation(
    await Conversation.create({
      userId,
      title: input.title ?? NEW_TITLE,
      collectionId: input.collectionId ?? null,
      memoryIds,
      lastMessageAt: new Date(),
    }),
  );
}

export const getConversation = async (userId: string, id: string) =>
  toConversation(await getOwned(userId, id));

export async function renameConversation(
  userId: string,
  id: string,
  title: string,
): Promise<ConversationDto> {
  const conversation = await getOwned(userId, id);
  conversation.title = title;
  await conversation.save();
  return toConversation(conversation);
}

export async function deleteConversation(userId: string, id: string): Promise<void> {
  await transaction(async (session) => {
    const result = await Conversation.deleteOne({ _id: id, userId }, { session });
    if (!result.deletedCount) throw notFound('Conversation');
    await Message.deleteMany({ userId, conversationId: id }, { session });
  });
}

/** Newest page first; each page is returned in reading order. */
export async function listMessages(userId: string, id: string, limit: number, cursor?: string) {
  await getOwned(userId, id);
  const rows = await Message.find({
    userId,
    conversationId: id,
    ...(cursor ? { $and: [afterCursor('createdAt', cursor, -1)] } : {}),
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1);
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  return new Page(
    items.reverse().map(toMessage),
    rows.length > limit && last ? encodeCursor(last.createdAt, last._id) : null,
  );
}

async function resolveScope(
  userId: string,
  conversation: ConversationFields,
): Promise<Types.ObjectId[] | null> {
  if (conversation.memoryIds.length) return [...conversation.memoryIds];
  if (!conversation.collectionId) return null;
  const rows = await Memory.find({ userId, collectionIds: conversation.collectionId, deletedAt: null })
    .select('_id')
    .limit(1000);
  return rows.map((row) => row._id);
}

/** Checks everything that can be refused with a normal HTTP error, before streaming starts. */
export async function prepareQuestion(userId: string, conversationId: string) {
  const conversation = await getOwned(userId, conversationId);
  return { conversation, ...(await requireAi(userId)) };
}

export async function* answerQuestion(
  userId: string,
  { conversation, ai, model }: Awaited<ReturnType<typeof prepareQuestion>>,
  question: string,
  signal: AbortSignal,
): AsyncGenerator<AskEvent> {
  const conversationId = conversation._id;
  const previous = await Message.find({ userId, conversationId, status: 'complete' })
    .sort({ createdAt: -1, _id: -1 })
    .limit(HISTORY_TURNS);
  const history: ChatTurn[] = previous.reverse().map((message) => ({
    role: message.role,
    // Old labels would clash with the labels of this turn's sources.
    content: message.content.replace(/\s?\[S\d+\]/g, '').slice(0, 2000),
  }));
  await Message.create({ userId, conversationId, role: 'user', content: question });
  if (conversation.title === NEW_TITLE) conversation.title = excerpt(question, 60).slice(0, 120);
  conversation.lastMessageAt = new Date();
  await conversation.save();

  const save = async (fields: Partial<MessageFields>) => {
    const message = await Message.create({ userId, conversationId, role: 'assistant', ...fields });
    await Conversation.updateOne({ _id: conversationId, userId }, { lastMessageAt: new Date() });
    return toMessage(message);
  };

  let content = '';
  let sources: Source[] = [];
  let usedModel = model;
  const usage = { inputTokens: 0, outputTokens: 0 };
  try {
    const plan = await planQuestion(ai, userId, question, history);
    sources = await retrieve(ai, userId, plan, await resolveScope(userId, conversation));
    if (sources.length === 0) {
      yield { type: 'delta', text: NOT_FOUND_ANSWER };
      yield {
        type: 'done',
        message: await save({ content: NOT_FOUND_ANSWER, grounded: false }),
        conversationTitle: conversation.title,
      };
      return;
    }
    yield { type: 'sources', citations: sources.map((source) => toCitation(fromSource(source))) };

    const turns: ChatTurn[] = [...history, { role: 'user', content: buildPrompt(question, sources) }];
    for await (const part of ai.stream({ system: ANSWER_RULES, turns, model, signal })) {
      usedModel = part.model ?? usedModel;
      if (part.usage) {
        usage.inputTokens += part.usage.inputTokens;
        usage.outputTokens += part.usage.outputTokens;
      }
      if (!part.text) continue;
      content += part.text;
      yield { type: 'delta', text: part.text };
    }
    if (!content.trim()) throw new Error('The model returned an empty answer');
    const checked = checkCitations(content, sources);
    // Only citations in the factual part count as evidence.
    const cited = checkCitations(splitAnswer(checked.text).answer, sources).used;
    const message = await save({
      content: checked.text,
      grounded: cited.length > 0,
      citations: checked.used.map(fromSource),
      model: usedModel,
      ...usage,
    });
    yield { type: 'done', message, conversationTitle: conversation.title };
  } catch (error) {
    const stopped = signal.aborted;
    const checked = checkCitations(content, sources);
    await save({
      content: checked.text,
      status: stopped ? 'stopped' : 'failed',
      citations: checked.used.map(fromSource),
      model: usedModel,
      ...usage,
    });
    if (stopped) return;
    logger.error({ err: error }, 'Answer failed');
    yield error instanceof AppError
      ? { type: 'error', code: error.code, message: error.message }
      : { type: 'error', code: 'AI_FAILED', message: 'The answer could not be completed. Please try again.' };
  } finally {
    if (usage.inputTokens || usage.outputTokens) await recordUsage(userId, 'chat', usedModel, usage);
  }
}
