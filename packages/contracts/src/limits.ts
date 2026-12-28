/**
 * Plain values shared with the browser. Kept apart from the schemas, so a client
 * that needs a limit does not also ship the validation library.
 */
/** The most pages of a scan where several people share a server. */
export const maxSharedPages = 30;
export const maxSitePages = 5_000;
