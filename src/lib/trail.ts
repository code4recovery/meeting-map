import { useCallback, useEffect, useState } from 'react';
import type { Meeting } from '../api';
import { msg } from './i18n';
import { meetingPath, parseMeetingLink, siteUrl } from './links';
import { cleanText } from './meetings';

interface Entry {
  trail: Meeting[];
  /** Whether the browser's previous page is this trail without its last meeting. */
  fromPrevious: boolean;
  /** The address of the list the trail started from, to go back to it after a reload. */
  list: string;
}

const current = (): Entry => {
  const { trail, fromPrevious, list } = (history.state ?? {}) as Partial<Entry>;
  return {
    trail: Array.isArray(trail) ? trail : [],
    fromPrevious: fromPrevious === true,
    list: typeof list === 'string' ? list : '/',
  };
};

/** The search part of the address of the list that is showing, or that the meeting showing was opened from. */
export const listSearch = () => (current().trail.length ? current().list.slice(1) : location.search);

/**
 * The meetings opened one from another, the last one showing. Each has its own address and place in the browser's
 * history, so it can be bookmarked, and the browser's Back button closes it. With none open, the address is the list's.
 */
export function useTrail() {
  const [trail, setTrail] = useState(() => current().trail);
  const shown = trail.at(-1) ?? null;

  useEffect(() => {
    const onPop = () => setTrail(current().trail);
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    document.title = shown ? `${cleanText(shown.name)} · ${msg.title}` : msg.title;
    // Some browsers share this address instead of the one in the address bar.
    document.querySelector('link[rel=canonical]')?.setAttribute('href', siteUrl(shown ? meetingPath(shown) : location.pathname + location.search));
  }, [shown]);

  /** Replacing is for a meeting opened from its own link: the address is already there. */
  const go = useCallback((next: Meeting[], how: 'push' | 'replace' = 'push') => {
    const { trail: before, list: listBefore } = current();
    const list = before.length ? listBefore : parseMeetingLink(location.search) ? '/' : location.pathname + location.search;
    if (how === 'push' && !next.length && !before.length) return;
    const extendsBefore = next.length === before.length + 1 && before.every((m, i) => m.id === next[i].id);
    const entry: Entry = { trail: next, fromPrevious: how === 'push' && extendsBefore, list };
    const path = next.length ? meetingPath(next.at(-1)!) : list;
    if (how === 'push') history.pushState(entry, '', path);
    else history.replaceState(entry, '', path);
    setTrail(next);
  }, []);

  const back = useCallback(() => {
    const { trail: open, fromPrevious } = current();
    if (fromPrevious) history.back();
    else go(open.slice(0, -1));
  }, [go]);

  /** Keeps the address matching the list. A link to a meeting stays until the meeting has been looked up. */
  const showList = useCallback((path: string) => {
    if (current().trail.length || parseMeetingLink(location.search) || path === location.pathname + location.search) return;
    history.replaceState(history.state, '', path);
    document.querySelector('link[rel=canonical]')?.setAttribute('href', siteUrl(path));
  }, []);

  return { trail, go, back, showList };
}
