import assert from 'node:assert/strict';
import test from 'node:test';
import { editorialTestRuntime } from '../../../../scripts/editorial-test-runtime.mjs';

test('Image moves and deletions return in place, keep the same atomic order checks and revalidate only on success', async () => {
  const calls = [];
  const rows = [
    { id: 'text', section_id: 'section', block_type: 'text', sort_order: 1, created_at: '', title: null, body: 'Testo' },
    { id: 'image', section_id: 'section', block_type: 'image', sort_order: 2, created_at: '', editor_notes: null },
  ];
  const load = editorialTestRuntime({
    'next/cache': { revalidatePath: path => calls.push(path) },
    'next/navigation': { redirect: () => { throw new Error('Image mutation redirected'); } },
    '@/lib/supabase/server': { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) } }) },
    '@/lib/kdp/editorial-book-mode': { getBookContentMode: async () => 'editorial' },
    '@/lib/kdp/sections': { listSections: async () => ({ data: [{ id: 'section',
      settings: { editorial_builder_v1: { version: 1, revision: 0, subsections: [] } } }] }) },
    '@/lib/kdp/section-blocks': { listSectionBlocks: async () => ({ data: rows }) },
    '@/lib/kdp/editorial-repository': { applyEditorialChange: async (_client, input) => {
      calls.push(input);
      return { data: { revision: 1, block_id: 'image' }, error: null };
    } },
    '@/lib/kdp/editorial-image-storage': { cleanupEditorialImages: async () => { calls.push('cleanup'); return true; } },
  });
  const { updateEditorialImageInPlaceAction } = load('src/app/libri/[id]/contenuti/editorial-actions.ts');
  const form = new FormData();
  for (const [key, value] of Object.entries({ book_id: 'book', section_id: 'section', block_id: 'image', revision: '0',
    operation: 'move_image', direction: 'up' })) form.set(key, value);
  assert.equal((await updateEditorialImageInPlaceAction(form)).error, undefined);
  assert.deepEqual(calls[0].order, ['text', 'image']);
  assert.equal(calls[0].change.operation, 'image_v2');
  assert.deepEqual(calls[0].change.order, ['image', 'text']);
  assert.deepEqual(calls[0].change.placement, { scope: 'group', subsection_id: null, edge: 'before' });
  assert.deepEqual(calls.slice(1), ['/libri/book', '/libri/book/contenuti', '/libri/book/anteprima', 'cleanup']);
  calls.length = 0;
  form.set('operation', 'delete_image');
  form.set('revision', '1');
  assert.match((await updateEditorialImageInPlaceAction(form)).error, /contenuto è cambiato/);
  assert.deepEqual(calls, []);
  form.set('revision', '0');
  assert.equal((await updateEditorialImageInPlaceAction(form)).error, undefined);
  assert.equal(calls[0].change.operation, 'delete_text');
  assert.equal(calls[0].change.block_id, 'image');
});

test('Builder cleanup retains its ledger on Storage failure and retries file before asset deletion', async () => {
  const calls = []; let fail = true; let ledger = true; let references = 0;
  const client = {
    rpc: async () => ({ error: null }),
    from(table) {
      const query = {
        select() { return query; }, eq() { return query; }, order() { return query; }, range() { return query; },
        then(resolve) { return Promise.resolve(table === 'kdp_assets'
          ? { data: ledger ? [{ id: 'asset', file_path: 'owner/book/asset/image.png' }] : [], count: ledger ? 1 : 0, error: null }
          : { count: references, error: null }).then(resolve); },
      };
      return query;
    },
    storage: { from: () => ({ remove: async paths => {
      calls.push(['remove', paths]); return { data: fail ? null : paths.map(name => ({ name })), error: fail ? { message: 'offline' } : null };
    } }) },
  };
  const load = editorialTestRuntime({ '@/lib/kdp/assets': { deleteAsset: async () => {
    calls.push(['delete']); ledger = false; return { data: { assetId: 'asset' }, error: null };
  } } });
  const { cleanupEditorialImages } = load('src/lib/kdp/editorial-image-storage.ts');
  assert.equal(await cleanupEditorialImages(client, 'book'), false);
  assert.equal(ledger, true); assert.equal(calls.length, 1);
  fail = false; references = 1;
  assert.equal(await cleanupEditorialImages(client, 'book'), false);
  assert.equal(calls.length, 1);
  references = 0;
  assert.equal(await cleanupEditorialImages(client, 'book'), true);
  assert.deepEqual(calls.map(c => c[0]), ['remove', 'remove', 'delete']);
  assert.equal(ledger, false);
});

test('An empty Storage response retains the tombstone and a late file is removed on retry', async () => {
  let present = false; let ledger = true; const calls = [];
  const client = {
    rpc: async () => ({ error: null }),
    from(table) {
      const query = { select() { return query; }, eq() { return query; }, order() { return query; }, range() { return query; },
        then(resolve) { return Promise.resolve(table === 'kdp_assets'
          ? { data: ledger ? [{ id: 'asset', file_path: 'owner/book/image.png' }] : [], count: ledger ? 1 : 0, error: null }
          : { count: 0, error: null }).then(resolve); } };
      return query;
    },
    storage: { from: () => ({ remove: async paths => {
      calls.push('remove'); return { data: present ? paths.map(name => ({ name })) : [], error: null };
    } }) },
  };
  const { cleanupEditorialImages } = editorialTestRuntime({ '@/lib/kdp/assets': {
    deleteAsset: async () => { calls.push('delete'); ledger = false; return { data: { assetId: 'asset' }, error: null }; },
  } })('src/lib/kdp/editorial-image-storage.ts');
  assert.equal(await cleanupEditorialImages(client, 'book'), false);
  assert.equal(ledger, true);assert.deepEqual(calls, ['remove']);
  present = true;
  assert.equal(await cleanupEditorialImages(client, 'book'), true);
  assert.equal(ledger, false);assert.deepEqual(calls, ['remove', 'remove', 'delete']);
});

test('A collector failure stops cleanup before touching Storage or asset records', async () => {
  const client = { rpc: async () => ({ error: { message: 'offline' } }), from() { throw new Error('must not query'); } };
  const { cleanupEditorialImages } = editorialTestRuntime()('src/lib/kdp/editorial-image-storage.ts');
  assert.equal(await cleanupEditorialImages(client, 'book'), false);
});

test('Capped pages and retained tombstones do not starve later Storage cleanup', async () => {
  const rows = Array.from({ length: 4 }, (_, i) => ({ id: String(i), file_path: `owner/book/${i}.png` }));
  const removed = []; const deleted = []; const pageStarts = [];
  const client = {
    rpc: async () => ({ error: null }),
    from(table) {
      let start = 0;
      const query = { select() { return query; }, eq() { return query; }, order() { return query; },
        range(from) { start = from; pageStarts.push(from); return query; },
        then(resolve) { return Promise.resolve(table === 'kdp_assets'
          ? { data: rows.slice(start, start + 2), count: rows.length, error: null }
          : { count: 0, error: null }).then(resolve); } };
      return query;
    },
    storage: { from: () => ({ remove: async ([path]) => {
      removed.push(path); return { data: path.endsWith('/3.png') ? [{ name: path }] : [], error: null };
    } }) },
  };
  const { cleanupEditorialImages } = editorialTestRuntime({ '@/lib/kdp/assets': {
    deleteAsset: async (_client, _book, id) => { deleted.push(id); return { data: { assetId: id }, error: null }; },
  } })('src/lib/kdp/editorial-image-storage.ts');
  assert.equal(await cleanupEditorialImages(client, 'book'), false);
  assert.deepEqual(pageStarts, [0, 2]);assert.equal(removed.length, 4);assert.deepEqual(deleted, ['3']);
});

test('The recovery inventory includes all dedicated assets despite response caps', async () => {
  const rows = [{ id: 'first' }, { id: 'old-pending' }, { id: 'last' }];
  const client = { from() {
    let start = 0;
    const query = { select() { return query; }, eq() { return query; }, in() { return query; }, order() { return query; },
      range(from) { start = from; return query; },
      then(resolve) { return Promise.resolve({ data: rows.slice(start, start + 1), count: rows.length, error: null }).then(resolve); } };
    return query;
  } };
  const { listEditorialImageAssets } = editorialTestRuntime()('src/lib/kdp/assets.ts');
  assert.deepEqual(await listEditorialImageAssets(client, 'book'), { data: rows, error: null });
});
