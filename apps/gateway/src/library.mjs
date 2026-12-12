import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sendError } from './http-response.mjs';

const MIME_TYPES = Object.freeze({
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
});

const MAX_SCAN_DEPTH = 3;
const MAX_SCAN_ITEMS = 200;
const OPAQUE_ID_PATTERN = /^[0-9a-f]{16}$/;

function isContainedInRoot(rootReal, targetReal) {
  const prefix = rootReal.endsWith(path.sep) ? rootReal : `${rootReal}${path.sep}`;
  return targetReal.startsWith(prefix);
}

function titleFromFilename(filename) {
  const base = path.basename(filename, path.extname(filename));
  return base.replace(/[._-]+/g, ' ').trim() || base;
}

/**
 * Creates a read-only, opaque-ID local media library scoped strictly to mediaRoot.
 * Never exposes filesystem paths to clients.
 * @param {{ mediaRoot?: string }} [options]
 */
export function createMediaLibrary(options = {}) {
  const rawRoot = typeof options.mediaRoot === 'string' ? options.mediaRoot.trim() : '';

  function resolveRoot() {
    if (!rawRoot) return null;
    try {
      const rootReal = fs.realpathSync(rawRoot);
      const stat = fs.statSync(rootReal);
      return stat.isDirectory() ? rootReal : null;
    } catch {
      return null;
    }
  }

  function scanCatalog() {
    const rootReal = resolveRoot();
    if (!rootReal) {
      return { rootReal: null, entries: new Map() };
    }

    /** @type {Map<string, { id: string, title: string, extension: string, mimeType: string, sizeBytes: number, filePath: string }>} */
    const entries = new Map();

    function walk(dirPath, depth) {
      if (depth > MAX_SCAN_DEPTH || entries.size >= MAX_SCAN_ITEMS) return;
      let dirEntries;
      try {
        dirEntries = fs.readdirSync(dirPath, { withFileTypes: true });
      } catch {
        return;
      }
      dirEntries.sort((a, b) => a.name.localeCompare(b.name));

      for (const dirent of dirEntries) {
        if (entries.size >= MAX_SCAN_ITEMS) break;
        const candidate = path.join(dirPath, dirent.name);
        let realPath;
        let stat;
        try {
          realPath = fs.realpathSync(candidate);
          if (!isContainedInRoot(rootReal, realPath)) continue;
          stat = fs.statSync(realPath);
        } catch {
          continue;
        }

        if (stat.isDirectory()) {
          walk(realPath, depth + 1);
          continue;
        }
        if (!stat.isFile()) continue;

        const ext = path.extname(dirent.name).toLowerCase();
        const mimeType = MIME_TYPES[ext];
        if (!mimeType) continue;

        const relPosix = path.relative(rootReal, realPath).split(path.sep).join('/');
        const id = crypto.createHash('sha256').update(relPosix).digest('hex').slice(0, 16);
        entries.set(id, {
          id,
          title: titleFromFilename(dirent.name),
          extension: ext.slice(1),
          mimeType,
          sizeBytes: stat.size,
          filePath: realPath,
        });
      }
    }

    walk(rootReal, 0);
    return { rootReal, entries };
  }

  function listItems() {
    const { rootReal, entries } = scanCatalog();
    if (!rootReal) {
      return { mode: 'sample', items: [] };
    }
    const items = Array.from(entries.values()).map((entry) => ({
      id: entry.id,
      title: entry.title,
      mediaType: 'video',
      extension: entry.extension,
      sizeBytes: entry.sizeBytes,
      streamUrl: `/api/v1/library/items/${entry.id}/stream`,
    }));
    return { mode: 'live', items };
  }

  /**
   * Streams a media item by opaque ID with HTTP Range (206 Partial Content) support.
   * @param {string} id
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {Record<string, string>} corsHeaders
   */
  function streamItem(id, req, res, corsHeaders) {
    if (!OPAQUE_ID_PATTERN.test(id)) {
      sendError(res, 404, 'not_found', 'Media item not found.', corsHeaders);
      return;
    }

    const { rootReal, entries } = scanCatalog();
    const entry = entries.get(id);
    if (!rootReal || !entry) {
      sendError(res, 404, 'not_found', 'Media item not found.', corsHeaders);
      return;
    }

    let realPath;
    let stat;
    try {
      realPath = fs.realpathSync(entry.filePath);
      if (!isContainedInRoot(rootReal, realPath)) {
        sendError(res, 404, 'not_found', 'Media item not found.', corsHeaders);
        return;
      }
      stat = fs.statSync(realPath);
    } catch {
      sendError(res, 404, 'not_found', 'Media item not found.', corsHeaders);
      return;
    }

    const totalSize = stat.size;
    const rangeHeader = typeof req.headers?.range === 'string' ? req.headers.range : undefined;
    const baseHeaders = {
      'Content-Type': entry.mimeType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders,
    };

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match) {
        res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${totalSize}` });
        res.end();
        return;
      }
      let start = match[1] === '' ? 0 : Number(match[1]);
      let end = match[2] === '' ? totalSize - 1 : Number(match[2]);
      if (match[1] === '' && match[2] !== '') {
        // Suffix range: last N bytes.
        const suffixLen = Number(match[2]);
        start = Math.max(0, totalSize - suffixLen);
        end = totalSize - 1;
      }
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        start >= totalSize ||
        end < start
      ) {
        res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${totalSize}` });
        res.end();
        return;
      }
      end = Math.min(end, totalSize - 1);
      const chunkLength = end - start + 1;
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Content-Length': chunkLength,
      });
      const stream = fs.createReadStream(realPath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) {
          sendError(res, 500, 'stream_error', 'Could not read media stream.', corsHeaders);
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
      return;
    }

    res.writeHead(200, {
      ...baseHeaders,
      'Content-Length': totalSize,
    });
    const stream = fs.createReadStream(realPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        sendError(res, 500, 'stream_error', 'Could not read media stream.', corsHeaders);
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  }

  return {
    listItems,
    streamItem,
  };
}
