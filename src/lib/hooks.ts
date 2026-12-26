import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

/**
 * useState that survives reloads. Stored on this device only.
 * `override` gives a different value to start with, from what's stored. It isn't stored itself until it's changed.
 */
export function usePersistentState<T>(
  key: string, initial: T, override?: (stored: T) => T,
): [T, Dispatch<SetStateAction<T>>] {
  const [start] = useState<T>(() => {
    let stored = initial;
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) stored = JSON.parse(saved) as T;
    } catch {
      // Storage is blocked or damaged: start fresh.
    }
    return override ? override(stored) : stored;
  });
  const [value, setValue] = useState(start);
  const untouched = useRef(override !== undefined);
  useEffect(() => {
    if (untouched.current && value === start) return;
    untouched.current = false;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage is full or blocked: the app still works for this visit.
    }
  }, [key, value, start]);
  return [value, setValue];
}

export function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/** The current time, updated every minute so "in progress" labels stay right. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/**
 * The height covered by an on-screen keyboard. Opening one makes phones scroll the page to lift the text field above it,
 * but our panel moves the field up too, so together they take it out of view. The page stays put: only the panel scrolls.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      // Someone zoomed in has to be able to move around.
      if (viewport.scale > 1.01) return setHeight(0);
      const covered = Math.round(innerHeight - viewport.height);
      setHeight(covered > 100 ? covered : 0);
      if (scrollY > 0 || viewport.offsetTop > 0) scrollTo(0, 0);
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      removeEventListener('scroll', update);
    };
  }, []);
  return height;
}
