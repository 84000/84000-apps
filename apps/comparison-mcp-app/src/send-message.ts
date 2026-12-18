/** The part of the ext-apps `App` that posts a message to the conversation. */
export interface MessageApp {
  sendMessage(params: {
    role: 'user';
    content: { type: 'text'; text: string }[];
  }): Promise<{ isError?: boolean }>;
}

/**
 * Posts `text` to the conversation as the user's message, the way the policy
 * editor's "Tell Claude" does. Only for a user-clicked send: hosts show a
 * trust warning on app messages. Resolves `true` when the host accepted it.
 */
export function createMessageSender(app: MessageApp) {
  return async (text: string): Promise<boolean> => {
    try {
      const result = await app.sendMessage({
        role: 'user',
        content: [{ type: 'text', text }],
      });
      return result.isError !== true;
    } catch {
      return false;
    }
  };
}
