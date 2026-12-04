/**
 * The invitation token of a sign-up or verification link. It travels in the address's fragment
 * (#invitation=…), which browsers never send to a server, so it stays out of server logs.
 */
export const invitationFromFragment = (fragment: string | null): string | null =>
  new URLSearchParams(fragment ?? '').get('invitation') || null;
