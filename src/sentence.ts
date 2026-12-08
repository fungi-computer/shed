/**
 * A host's lowercase clause as the sentence a page sets on its own line:
 * capitalised, ended with a full stop, and without a "Your Computer didn't
 * start:" lead-in, which every page already says in its own heading.
 */
export function asSentence(text: string): string {
  const reason = text.replace(startLeadIn, "").trim();
  const clause = reason === "" ? text.trim() : reason;
  const sentence = `${clause.charAt(0).toUpperCase()}${clause.slice(1)}`;
  return /[.!?]$/u.test(sentence) ? sentence : `${sentence}.`;
}

/** The lead-in a start failure's stated cause may carry, once or repeated. */
export const startLeadIn = /^(?:Your Computer didn't start\.?:?\s*)+/iu;
