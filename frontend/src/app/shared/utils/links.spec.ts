import { linkify, linksIn } from './links';

/** The text with each link as [text→href]. */
const marked = (text: string): string =>
  linkify(text).map((part) => (part.href ? `[${part.text}→${part.href}]` : part.text)).join('');

describe('linkify', () => {
  it('finds http, https and www. addresses, and leaves the rest as text', () => {
    expect(marked('Ver https://example.com/a?b=1#c y www.example.org/x, gracias'))
      .toBe('Ver [https://example.com/a?b=1#c→https://example.com/a?b=1#c] y [www.example.org/x→https://www.example.org/x], gracias');
    expect(marked('HTTP://EJEMPLO.COM')).toBe('[HTTP://EJEMPLO.COM→HTTP://EJEMPLO.COM]');
  });

  it('leaves out what ends the sentence around an address', () => {
    expect(marked('Mira https://x.com/a. ¿Y http://y.com/b?')).toBe('Mira [https://x.com/a→https://x.com/a]. ¿Y [http://y.com/b→http://y.com/b]?');
    expect(marked('(ver https://x.com/a)')).toBe('(ver [https://x.com/a→https://x.com/a])');
    expect(marked('«https://x.com/a», "https://y.com"')).toBe('«[https://x.com/a→https://x.com/a]», "[https://y.com→https://y.com]"');
  });

  it('keeps a bracket that the address itself opened', () => {
    const address = 'https://es.wikipedia.org/wiki/Kanban_(desarrollo)';
    expect(marked(`${address}.`)).toBe(`[${address}→${address}].`);
  });

  it('makes links of http and https addresses only', () => {
    for (const text of [
      'javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd', 'ftp://www.x.com/f', 'ana@www.x.com',
      'https://', 'https:///x', 'www.', 'xhttps://x.com',
    ]) {
      expect(linkify(text).filter((part) => part.href)).toEqual([]);
    }
  });

  it('gives back the whole text: joined again, the pieces are what was written', () => {
    const text = 'Línea 1\n  https://a.com/x,  www.b.com\n\nfin (https://c.com) <b>no</b>';
    expect(linkify(text).map((part) => part.text).join('')).toBe(text);
    expect(linkify('')).toEqual([]);
  });

  it('lists the addresses of a text once each, in order', () => {
    expect(linksIn('https://a.com y www.b.com, otra vez https://a.com')).toEqual(['https://a.com', 'https://www.b.com']);
    expect(linksIn(null)).toEqual([]);
  });
});
