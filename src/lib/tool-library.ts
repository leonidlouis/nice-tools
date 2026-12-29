import { TOOLS, currentPath } from './catalog';

type Library = { pinned: string[]; recent: string[] };
const key = 'nice-tools.library.v1';
const empty: Library = { pinned: [], recent: [] };
const tools = new Map(TOOLS.map(tool => [tool.href, tool]));
const listeners = new Set<() => void>();
let previousRaw: string | null = null;
let snapshot = empty;

function toolPaths(value: unknown, limit: number) {
  if (!Array.isArray(value)) return [];
  const paths = value.flatMap(path => typeof path === 'string' ? currentPath(path) : []);
  return [...new Set(paths.filter(path => tools.has(path)))].slice(0, limit);
}

export function librarySnapshot() {
  try {
    const raw = localStorage.getItem(key);
    if (raw !== previousRaw) {
      previousRaw = raw;
      snapshot = empty;
      if (raw) {
        const parsed = JSON.parse(raw);
        snapshot = { pinned: toolPaths(parsed?.pinned, 20), recent: toolPaths(parsed?.recent, 12) };
      }
    }
  } catch {
    // Use the last readable snapshot if this browser blocks storage.
  }
  return snapshot;
}

export function emptyLibrarySnapshot() {
  return empty;
}

export function onLibraryChange(listener: () => void) {
  listeners.add(listener);
  const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) listener(); };
  window.addEventListener('storage', storage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', storage);
  };
}

function store(next: Library) {
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    return false;
  }
  listeners.forEach(listener => listener());
  return true;
}

export function togglePinnedTool(path: string) {
  if (!tools.has(path)) return false;
  const library = librarySnapshot();
  if (library.pinned.includes(path)) return store({ ...library, pinned: library.pinned.filter(current => current !== path) });
  if (library.pinned.length >= 20) return false;
  return store({ ...library, pinned: [path, ...library.pinned] });
}

export function recordToolVisit(path: string) {
  if (!tools.has(path)) return;
  const library = librarySnapshot();
  if (library.recent[0] === path) return;
  store({ ...library, recent: [path, ...library.recent.filter(current => current !== path)].slice(0, 12) });
}

export function toolAtPath(path: string) {
  return tools.get(path);
}

export function clearToolLibrary() {
  try {
    localStorage.removeItem(key);
  } catch {
    return false;
  }
  listeners.forEach(listener => listener());
  return true;
}
