import { EnketoTransformOutput } from './enketoTransform';

export interface PreviewPayload {
  id: string;
  fileName: string;
  xml: string;
  transformed?: EnketoTransformOutput;
  createdAt: number;
}

const STORAGE_PREFIX = 'kobo_webforms_preview_';
const MAX_LOCAL_PREVIEWS = 5;
const MAX_HASH_LENGTH = 1_500_000;
const DB_NAME = 'kobo_webforms_preview_db';
const STORE_NAME = 'previews';

const inMemoryPayloads = new Map<string, PreviewPayload>();

function bytesToBase64Url(bytes: Uint8Array): string {
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array<ArrayBuffer> {
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function compressString(text: string): Promise<{ mode: 'd' | 'r'; encoded: string }> {
  const encodedText = new TextEncoder().encode(text);
  const rawBytes = new Uint8Array(new ArrayBuffer(encodedText.byteLength));
  rawBytes.set(encodedText);
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      void writer.write(rawBytes);
      void writer.close();
      const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
      return { mode: 'd', encoded: bytesToBase64Url(compressed) };
    } catch {
      // Fall back to uncompressed base64url
    }
  }
  return { mode: 'r', encoded: bytesToBase64Url(rawBytes) };
}

async function decompressString(mode: string, encoded: string): Promise<string> {
  const bytes = base64UrlToBytes(encoded);
  if (mode === 'd' && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    void writer.write(bytes);
    void writer.close();
    const decompressed = new Uint8Array(await new Response(ds.readable).arrayBuffer());
    return new TextDecoder().decode(decompressed);
  }
  return new TextDecoder().decode(bytes);
}

function pruneOldLocalPreviews(): void {
  try {
    const entries: Array<{ key: string; createdAt: number }> = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX)) {
        let createdAt = 0;
        try {
          const parsed = JSON.parse(localStorage.getItem(key) || '{}');
          createdAt = typeof parsed.createdAt === 'number' ? parsed.createdAt : 0;
        } catch {
          createdAt = 0;
        }
        entries.push({ key, createdAt });
      }
    }
    if (entries.length > MAX_LOCAL_PREVIEWS) {
      entries.sort((a, b) => b.createdAt - a.createdAt);
      entries.slice(MAX_LOCAL_PREVIEWS).forEach((entry) => {
        localStorage.removeItem(entry.key);
      });
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

function openPreviewDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveToIndexedDb(payload: PreviewPayload): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openPreviewDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IndexedDB errors
  }
}

async function loadFromIndexedDb(id: string): Promise<PreviewPayload | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openPreviewDb();
    const result = await new Promise<PreviewPayload | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as PreviewPayload) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export function savePreviewPayloadSync(payload: PreviewPayload): void {
  inMemoryPayloads.set(payload.id, payload);
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${payload.id}`, JSON.stringify(payload));
    pruneOldLocalPreviews();
  } catch {
    // Fall back to IndexedDB / URL hash / window.opener
  }
  void saveToIndexedDb(payload);
}

export function updatePreviewTransformed(
  id: string,
  transformed: EnketoTransformOutput
): void {
  const mem = inMemoryPayloads.get(id);
  if (mem) {
    inMemoryPayloads.set(id, { ...mem, transformed });
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${id}`);
    if (raw) {
      const parsed = JSON.parse(raw) as PreviewPayload;
      parsed.transformed = transformed;
      localStorage.setItem(`${STORAGE_PREFIX}${id}`, JSON.stringify(parsed));
    }
  } catch {
    // Ignore localStorage quota failures; update IndexedDB below
  }
  void (async () => {
    const existing = await loadFromIndexedDb(id);
    if (existing) {
      await saveToIndexedDb({ ...existing, transformed });
    }
  })();
}

export function getInMemoryPreviewPayload(id: string): PreviewPayload | null {
  return inMemoryPayloads.get(id) ?? null;
}

export function getPreviewUrl(id: string): string {
  return `${import.meta.env.BASE_URL}preview.html?id=${encodeURIComponent(id)}`;
}

export async function buildPreviewUrl(payload: PreviewPayload): Promise<string> {
  const base = getPreviewUrl(payload.id);
  try {
    const serialized = JSON.stringify({
      id: payload.id,
      fileName: payload.fileName,
      xml: payload.xml,
      createdAt: payload.createdAt,
    });
    const { mode, encoded } = await compressString(serialized);
    const fragment = `#${mode}=${encoded}`;
    if (fragment.length <= MAX_HASH_LENGTH) {
      return `${base}${fragment}`;
    }
  } catch {
    // Fallback to base URL if compression fails
  }
  return base;
}

export async function decodePreviewFromHash(hash: string): Promise<PreviewPayload | null> {
  if (!hash || hash.length < 4) return null;
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
  const eqIdx = trimmed.indexOf('=');
  if (eqIdx <= 0) return null;
  const mode = trimmed.slice(0, eqIdx);
  const encoded = trimmed.slice(eqIdx + 1);
  if ((mode !== 'd' && mode !== 'r') || !encoded) return null;
  try {
    const json = await decompressString(mode, encoded);
    const parsed = JSON.parse(json) as PreviewPayload;
    if (parsed && typeof parsed.xml === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function loadPreviewPayload(id: string): Promise<PreviewPayload | null> {
  const fromHash = await decodePreviewFromHash(window.location.hash);
  if (fromHash && fromHash.id === id) {
    return fromHash;
  }

  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${id}`);
    if (raw) {
      return JSON.parse(raw) as PreviewPayload;
    }
  } catch {
    // Fall back to IndexedDB
  }

  const fromIdb = await loadFromIndexedDb(id);
  if (fromIdb) {
    return fromIdb;
  }

  return fromHash;
}
