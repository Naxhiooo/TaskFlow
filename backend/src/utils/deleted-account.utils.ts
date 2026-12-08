/**
 * A deleted account keeps its row, so the tasks and comments it wrote keep an author: this name is all that is
 * left of it. Its address is unique to the row and can never receive mail (.invalid is reserved, RFC 2606), and the
 * real one is free for a new sign-up.
 */
export const DELETED_USER_NAME = 'Usuario eliminado';

const DELETED_DOMAIN = 'cuenta-eliminada.invalid';

export const deletedAccountEmail = (id: string): string => `${id}@${DELETED_DOMAIN}`;

export const isDeletedAccount = (user: { email: string }): boolean => user.email.endsWith(`@${DELETED_DOMAIN}`);
