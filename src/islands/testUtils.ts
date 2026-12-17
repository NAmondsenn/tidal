/**
 * Helpers shared by the island tests. Clip ids are numbered afresh on every drawing, so `sameIds` sets them aside (every id
 * and every reference to one becomes "clip") before two drawings are compared.
 */
export const sameIds = (markup: string): string => markup.replace(/(id="|url\(#)[^")]+/g, '$1clip')
