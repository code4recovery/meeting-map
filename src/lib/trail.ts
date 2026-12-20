import { useCallback, useEffect, useState } from 'react';
import type { Meeting } from '../api';
import { msg } from './i18n';
import { meetingPath } from './links';
import { cleanText } from './meetings';

interface Entry {
  trail: Meeting[];
  /** Whether the browser's previous page is this trail without its last meeting. */
  fromPrevious: boolean;
}

const current = (): Entry => {
  const { trail, fromPrevious } = (history.state ?? {}) as Partial<Entry>;
  return { trail: Array.isArray(trail) ? trail : [], fromPrevious: fromPrevious === true };
};

/**
 * The meetings opened one from another, the last one showing. Each has its own address and place in the browser's
 * history, so it can be bookmarked, and the browser's Back button closes it.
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
    const canonical = document.querySelector<HTMLLinkElement>('link[rel=canonical]');
    if (canonical) canonical.href = new URL(shown ? meetingPath(shown) : '/', canonical.href).href;
  }, [shown]);

  /** Replacing is for a meeting opened from its own link: the address is already there. */
  const go = useCallback((next: Meeting[], how: 'push' | 'replace' = 'push') => {
    const before = current().trail;
    if (how === 'push' && !next.length && !before.length) return;
    const extendsBefore = next.length === before.length + 1 && before.every((m, i) => m.id === next[i].id);
    const entry: Entry = { trail: next, fromPrevious: how === 'push' && extendsBefore };
    const path = next.length ? meetingPath(next.at(-1)!) : '/';
    if (how === 'push') history.pushState(entry, '', path);
    else history.replaceState(entry, '', path);
    setTrail(next);
  }, []);

  const back = useCallback(() => {
    const { trail: open, fromPrevious } = current();
    if (fromPrevious) history.back();
    else go(open.slice(0, -1));
  }, [go]);

  return { trail, go, back };
}
