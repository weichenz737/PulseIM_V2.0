export const MAX_CONVERSATION_NAME_LENGTH = 12

/** Generated group names include their three-dot suffix within the 12-character limit. */
export function defaultGroupName(value: string): string {
  const name = value.trim() || '新建群聊'
  const characters = Array.from(name)
  return characters.length <= MAX_CONVERSATION_NAME_LENGTH ? name
    : `${characters.slice(0, MAX_CONVERSATION_NAME_LENGTH - 3).join('')}...`
}

export function conversationNameTooLong(value: string): boolean {
  return Array.from(value.trim()).length > MAX_CONVERSATION_NAME_LENGTH
}
