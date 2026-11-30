import { randomUUID } from 'crypto';

export const generateSlug = (name: string): string => {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');

  const suffix = randomUUID().split('-')[0];
  return `${base}-${suffix}`;
};
