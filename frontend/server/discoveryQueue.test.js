import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

function indexedDbForTest() {
  const rows = new Map();
  const db = {
    objectStoreNames: { contains: () => true },
    transaction() {
      const transaction = { oncomplete: null, onerror: null, onabort: null };
      transaction.objectStore = () => ({
        get(key) {
          const request = { result: undefined, onsuccess: null, onerror: null };
          queueMicrotask(() => { request.result = rows.get(key); request.onsuccess?.(); });
          return request;
        },
        put(record) {
          queueMicrotask(() => { rows.set(record.key, record); transaction.oncomplete?.(); });
        },
        openCursor() {
          const request = { result: null, onsuccess: null };
          const keys = [...rows.keys()];
          let index = 0;
          const advance = () => {
            const key = keys[index++];
            request.result = key === undefined ? null : {
              key,
              delete: () => rows.delete(key),
              continue: () => queueMicrotask(advance)
            };
            request.onsuccess?.();
            if (key === undefined) queueMicrotask(() => transaction.oncomplete?.());
          };
          queueMicrotask(advance);
          return request;
        }
      });
      return transaction;
    }
  };
  return {
    rows,
    open() {
      const request = { result: db, onsuccess: null, onerror: null, onupgradeneeded: null };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    }
  };
}

test("cola IndexedDB: migración, ventana de tres fichas, progreso y aislamiento", async () => {
  const original = globalThis.indexedDB;
  const vite = await createServer({ envFile: false, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    delete globalThis.indexedDB;
    const queue = await vite.ssrLoadModule("/src/lib/discoveryQueue.ts");
    assert.deepEqual(await queue.readDiscoveryQueue("alice", "filtros-a"), []);

    const idb = indexedDbForTest();
    globalThis.indexedDB = idb;
    const titles = [{ mediaType: "movie", id: 7 }, { mediaType: "tv", id: 8 }];
    await queue.writeDiscoveryQueue("alice", "filtros-a", titles);
    assert.deepEqual(await queue.readDiscoveryQueue("alice", "filtros-a"), titles);
    assert.deepEqual(await queue.readDiscoveryQueue("bob", "filtros-a"), []);
    assert.deepEqual(await queue.readDiscoveryQueue("alice", "filtros-b"), []);

    const legacy = { version: 1, userId: "alice", scope: "old", keys: ["movie-7", "tv-8"], verifiedAt: Date.now() };
    assert.deepEqual(queue.parseCachedQueue(legacy, "alice", "old").entries.map((entry) => entry.key), ["movie-7", "tv-8"]);
    assert.deepEqual(queue.parseCachedQueue({ ...legacy, verifiedAt: Date.now() - 31 * 60 * 1000 }, "alice", "old").entries, []);
    assert.deepEqual(queue.parseCachedQueue({ ...legacy, keys: ["movie-7", "invalid"] }, "alice", "old").entries, []);
    assert.deepEqual(queue.parseCachedQueue({ ...legacy, userId: "bob" }, "alice", "old").entries, []);

    const inputs = Array.from({ length: 10 }, (_, index) => {
      const item = { id: index + 1, mediaType: "movie", title: `Movie ${index + 1}` };
      return { item, availability: { item, providerIds: [8], genreIds: [28], originalLanguage: "en", seriesType: null },
        details: { title: item.title }, watchOptions: { flatrate: [], hasRentOrBuy: false, link: null } };
    });
    assert.equal(await queue.writePreparedDiscoveryQueue("alice", "new", inputs), true);
    const prepared = await queue.readPreparedDiscoveryQueue("alice", "new");
    assert.equal(prepared.algorithmVersion, 2);
    assert.equal(idb.rows.get("alice:new").algorithmVersion, 2);
    assert.equal(prepared.entries.length, 10);
    assert.equal(prepared.entries.filter((entry) => entry.details).length, 3);
    assert.equal(prepared.entries.filter((entry) => entry.item).length, 3);
    assert.deepEqual(prepared.entries.map((entry) => entry.key), inputs.map((input) => `movie-${input.item.id}`));
    const progress = { currentKey: "movie-2", visitedKeys: ["movie-1"], historyKeys: ["movie-1", "movie-2"] };
    await queue.saveDiscoveryQueueProgress("alice", "new", progress);
    assert.equal((await queue.readPreparedDiscoveryQueue("alice", "new")).cursor, 1);
    assert.deepEqual((await queue.readPreparedDiscoveryQueue("alice", "new")).progress, progress);
    assert.equal(queue.parseCachedQueue({ ...idb.rows.get("alice:new"), algorithmVersion: undefined }, "alice", "new").algorithmVersion, 1);
    assert.equal((await queue.discoveryQueueSize("alice", "new")).prepared, 3);
    assert.equal((await queue.readPreparedDiscoveryQueue("bob", "new")).entries.length, 0);
    assert.equal(queue.parseCachedQueue(idb.rows.get("alice:new"), "alice", "new", Date.now() + 31 * 60 * 1000).entries.length, 10);
    assert.equal(queue.isFreshTimestamp(Date.now() - 7 * 60 * 60 * 1000, queue.DISCOVERY_CACHE_AGE.availability), false);
    assert.equal(queue.isFreshTimestamp(Date.now() - 7 * 60 * 60 * 1000, queue.DISCOVERY_CACHE_AGE.details), true);

    await queue.removeDiscoveryQueueItem("alice", "new", inputs[1].item);
    await queue.writePreparedDiscoveryQueue("alice", "new", inputs);
    assert.equal((await queue.readPreparedDiscoveryQueue("alice", "new")).entries.some((entry) => entry.key === "movie-2"), false);
    assert.deepEqual((await queue.readPreparedDiscoveryQueue("alice", "new")).progress, progress);

    await queue.removeDiscoveryQueueItem("alice", "filtros-a", titles[0]);
    await queue.writeDiscoveryQueue("alice", "filtros-a", titles);
    assert.deepEqual(await queue.readDiscoveryQueue("alice", "filtros-a"), [titles[1]]);
    await queue.writeDiscoveryQueue("bob", "filtros-a", titles);
    await queue.clearDiscoveryQueues("alice");
    assert.deepEqual(await queue.readDiscoveryQueue("alice", "filtros-a"), []);
    assert.equal((await queue.readPreparedDiscoveryQueue("alice", "new")).entries.length, 0);
    assert.deepEqual(await queue.readDiscoveryQueue("bob", "filtros-a"), titles);
  } finally {
    globalThis.indexedDB = original;
    await vite.close();
  }
});
