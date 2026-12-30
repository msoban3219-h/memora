/** The model writes this on its own line before anything that is not backed by the user's memories. */
export const SUGGESTION_MARKER = '[[SUGGESTION]]';

/** Separates grounded text from AI suggestions. Also works on a partly streamed answer. */
export function splitAnswer(content: string): { answer: string; suggestion: string | null } {
  const at = content.indexOf(SUGGESTION_MARKER);
  if (at === -1) return { answer: content.trimEnd(), suggestion: null };
  return {
    answer: content.slice(0, at).trimEnd(),
    suggestion: content.slice(at + SUGGESTION_MARKER.length).trim(),
  };
}
