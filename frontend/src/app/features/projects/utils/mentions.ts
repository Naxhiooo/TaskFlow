import { IProjectMember } from '../../../shared/interfaces/project.interface';
import { fold } from './task-filters';

/** A letter (accented ones too, as combining marks), a digit or _: what names are made of, in any language. */
const WORD = /[\p{L}\p{M}\p{N}_]/u.source;
/** What may come right before an @: the start of the text or anything but part of a word (not an email's @). */
const BEFORE_AT = /(?<=^|[^\p{L}\p{M}\p{N}_])/u.source;
/** The @ being typed right before the caret, and up to three words of a name after it. */
const TYPING = new RegExp(`${BEFORE_AT}@(${WORD}*(?: ${WORD}*){0,2})$`, 'u');

/** The text with a backslash (\x5c) before each character that means something in a regular expression. */
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\x5c]/g, (char) => '\x5c' + char);

/** The mention being typed before `caret`: what follows its @, and where the @ is. Null when there is none. */
export const mentionAt = (text: string, caret: number): { query: string; start: number } | null => {
  const match = TYPING.exec(text.slice(0, caret));
  return match ? { query: match[1], start: caret - match[0].length } : null;
};

/** The members whose name has the query in it, case and accents aside (fold: "jose" finds "José"). */
export const membersMatching = (members: IProjectMember[], query: string): IProjectMember[] => {
  const wanted = fold(query);
  return members.filter((m) => !!m.user?.name && fold(m.user.name).includes(wanted));
};

/**
 * The members a comment mentions, read from its text as it is sent: an @, the whole name, and then no more of a
 * word; case and accents aside. Longer names go first and take their text, so "@Ana López" mentions Ana López and
 * not also a member called Ana. A mention picked from the list and then deleted is no longer one.
 */
export const mentionedIn = (text: string, members: IProjectMember[]): string[] => {
  const named = members
    .map((member) => ({ id: member.userId, name: fold(member.user?.name?.trim() ?? '') }))
    .filter((member) => member.name)
    .sort((a, b) => b.name.length - a.name.length);

  let rest = fold(text);
  const ids: string[] = [];
  for (const member of named) {
    const left = rest.replace(new RegExp(`${BEFORE_AT}@${escapeRegExp(member.name)}(?!${WORD})`, 'gu'), ' ');
    if (left === rest) continue;
    ids.push(member.id);
    rest = left;
  }
  return ids;
};
