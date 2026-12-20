export const draftLimit = 3000;

export function validDraft(text: string) {
  return text.length <= draftLimit && text.trim().length > 0;
}
