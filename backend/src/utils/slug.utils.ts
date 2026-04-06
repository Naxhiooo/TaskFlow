import { v4 as uuidv4 } from 'uuid';

export const generateSlug = (name: string): string => {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');

  const suffix = uuidv4().split('-')[0];
  return `${base}-${suffix}`;
};
