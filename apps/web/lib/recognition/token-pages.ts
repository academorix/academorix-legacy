/**
 * The pages whose address holds a credential a person was mailed or sent (a family invite, a sign link,
 * a sign-in link, a share link, an account deletion link). They are plain pages: no analytics, no consent banner, no help chat, no
 * error-report URL with the token in it. Pure, so the shell, the analytics provider and the node test
 * all use the one rule (`/<locale>` prefix optional, query and hash ignored).
 */
const TOKEN_PAGE =
  /^(?:\/[a-z]{2,3}(?:-[a-z]{2,4})?)?\/(?:join\/[^/?#]+|documents\/sign\/[^/?#]+|auth\/magic|s\/[^/?#]+|delete-account\/[^/?#]+)\/?(?:[?#].*)?$/i;

export const isTokenPage = (path: string | null | undefined): boolean =>
  !!path && TOKEN_PAGE.test(path);
