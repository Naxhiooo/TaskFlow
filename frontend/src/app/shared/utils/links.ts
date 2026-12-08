/** A piece of a text: plain, or a web address that is shown as a link to `href`. */
export interface ITextPart {
  text: string;
  href?: string;
}

/** Addresses that start with http://, https:// or www., up to the first space, quote or angle bracket. */
const ADDRESS = /\b(?:https?:\/\/|www\.)[^\s<>"`]+/gi;

/** What ends the sentence around an address rather than the address: "mira https://x.com/a." */
const CLOSING_PUNCTUATION = /[.,;:!?…'’”»]/;
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

const count = (text: string, char: string): number => text.split(char).length - 1;

/** The address without what follows it in the sentence: a closing bracket counts only if the address opened it. */
const trimEnd = (address: string): string => {
  let end = address.length;
  while (end > 0) {
    const last = address[end - 1];
    const opener = PAIRS[last];
    const kept = address.slice(0, end);
    if (CLOSING_PUNCTUATION.test(last) || (opener && count(kept, last) > count(kept, opener))) end -= 1;
    else break;
  }
  return address.slice(0, end);
};

/** Where the link goes: only http and https (a www. address is https), and only an address that parses. */
const hrefOf = (address: string): string | null => {
  if (!/^(?:https?:\/\/|www\.)[^./]/i.test(address)) return null;
  const href = /^www\./i.test(address) ? `https://${address}` : address;
  try {
    const url = new URL(href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? href : null;
  } catch {
    return null;
  }
};

/** Splits a text into plain pieces and web addresses, in order: joined again, the pieces are the text. */
export const linkify = (text: string): ITextPart[] => {
  const parts: ITextPart[] = [];
  let from = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const at = match.index ?? 0;
    // A www. inside something else (ftp://www…, ana@www…) is not an address of its own.
    if (/^www\./i.test(match[0]) && /[/@.-]/.test(text[at - 1] ?? '')) continue;
    const address = trimEnd(match[0]);
    const href = hrefOf(address);
    if (!href) continue;
    if (at > from) parts.push({ text: text.slice(from, at) });
    parts.push({ text: address, href });
    from = at + address.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
};

/** The web addresses of a text, each once, in order: the links of a task's description. */
export const linksIn = (text: string | null | undefined): string[] =>
  [...new Set(linkify(text ?? '').flatMap((part) => (part.href ? [part.href] : [])))];
