export const regularPrompt =
  'You are a friendly assistant! Keep your responses concise and helpful.';

// The artifact tools (createDocument, updateDocument, …) were removed, so the
// prompt no longer describes them: models were told to call tools no chat
// route offered.
export const systemPrompt = (_options: { selectedChatModel: string }) =>
  regularPrompt;
