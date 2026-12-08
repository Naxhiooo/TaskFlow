import { mentionAt, mentionedIn, membersMatching } from './mentions';
import { IProjectMember } from '../../../shared/interfaces/project.interface';

const member = (userId: string, name: string) => ({ userId, user: { id: userId, name } }) as IProjectMember;

const ana      = member('u-ana', 'Ana');
const anaLopez = member('u-ana-lopez', 'Ana López');
const jose     = member('u-jose', 'José Pérez');
const anabel   = member('u-anabel', 'Anabel');
const members  = [ana, anaLopez, jose, anabel];

describe('mentions', () => {
  describe('the one being typed', () => {
    const at = (text: string) => mentionAt(text, text.length);

    it('starts at an @ at the start of the text or after a space, a line break or a bracket', () => {
      expect(at('@An')).toEqual({ query: 'An', start: 0 });
      expect(at('Hola @Jo')).toEqual({ query: 'Jo', start: 5 });
      expect(at('Mira esto\n@')).toEqual({ query: '', start: 10 });
      expect(at('(@Jo')).toEqual({ query: 'Jo', start: 1 });
    });

    it('is not an @ in the middle of a word, as in an email address', () => {
      expect(at('ana@empresa')).toBeNull();
      expect(at('Hola')).toBeNull();
    });

    it('reads accented letters and names of several words', () => {
      expect(at('@José Pé')).toEqual({ query: 'José Pé', start: 0 });
      expect(at('Hola @Ana López ')).toEqual({ query: 'Ana López ', start: 5 });
    });

    it('stops after three words, or at anything that cannot be part of a name', () => {
      expect(at('@uno dos tres cuatro')).toBeNull();
      expect(at('@Ana, ')).toBeNull();
    });

    it('is the one right before the caret', () => {
      expect(mentionAt('Hola @Jo y adiós', 8)).toEqual({ query: 'Jo', start: 5 });
    });
  });

  it('suggests the members whose name has the query in it, case and accents aside', () => {
    expect(membersMatching(members, 'jose')).toEqual([jose]);
    expect(membersMatching(members, 'LOP')).toEqual([anaLopez]);
    expect(membersMatching(members, 'ana')).toEqual([ana, anaLopez, anabel]);
    expect(membersMatching(members, '')).toEqual(members);
  });

  describe('the ones a comment makes', () => {
    it('are the members named in full after an @, case and accents aside', () => {
      expect(mentionedIn('@José Pérez, ¿lo revisas? cc @ana lopez', members).sort()).toEqual(['u-ana-lopez', 'u-jose']);
    });

    it('take the longest name: "@Ana López" is not also a mention of Ana', () => {
      expect(mentionedIn('Para @Ana López', members)).toEqual(['u-ana-lopez']);
      expect(mentionedIn('Para @Ana López y @Ana', members).sort()).toEqual(['u-ana', 'u-ana-lopez']);
    });

    it('need the name to end there: "@Anabel" is not a mention of Ana', () => {
      expect(mentionedIn('Hola @Anabel', members)).toEqual(['u-anabel']);
      expect(mentionedIn('Hola @Anas', members)).toEqual([]);
    });

    it('are none in an email address, or once the mention has been deleted', () => {
      expect(mentionedIn('Escribe a ana@Ana.com', members)).toEqual([]);
      expect(mentionedIn('Ya no menciono a nadie', members)).toEqual([]);
    });

    it('treat the characters of a name literally', () => {
      const odd = member('u-odd', 'J. (Dev)');
      expect(mentionedIn('Gracias @J. (Dev)', [odd])).toEqual(['u-odd']);
      expect(mentionedIn('Gracias @Jx (Dev)', [odd])).toEqual([]);
    });
  });
});
