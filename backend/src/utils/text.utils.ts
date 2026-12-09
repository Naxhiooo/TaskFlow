/** The start of a text, for the activity log: enough to recognise it, not all of it. */
export const excerpt = (text: string | null | undefined, length = 120): string | null =>
  !text ? null : text.length > length ? `${text.slice(0, length)}…` : text;
