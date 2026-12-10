import assert from 'node:assert/strict';
import test from 'node:test';
import { validateEditorialImage, editorialImageStyle } from '../editorial-images.ts';
import { planEditorialTextMove, planEditorialSubsectionMove } from '../editorial-hierarchy.ts';
import { planEditorialImageMove } from '../editorial-image-placement.ts';
import { convertEditorialSectionV2, documentLiteralText } from '../editorial-text-v2.ts';
import type { KdpSectionBlock } from '../section-blocks.ts';
import type { KdpSection } from '../sections.ts';
test('Image upload accepts PNG/JPG signatures and rejects spoofed, empty and oversized files',async()=>{
 assert.equal((await validateEditorialImage(new File([new Uint8Array([137,80,78,71,13,10,26,10])],'a.png',{type:'image/png'}))).extension,'png');
 assert.equal((await validateEditorialImage(new File([new Uint8Array([255,216,255,0])],'a.jpg',{type:'image/jpeg'}))).extension,'jpg');
 for(const f of [new File(['bad'],'a.png',{type:'image/png'}),new File([],'a.jpg',{type:'image/jpeg'}),new File([new Uint8Array(3*1024*1024+1)],'a.png',{type:'image/png'})]) await assert.rejects(validateEditorialImage(f));
 assert.deepEqual(editorialImageStyle('bad'),{size:'text',align:'center'});
 assert.deepEqual(editorialImageStyle('{"size":"small","align":"right"}'),{size:'small',align:'right'});
});

test('Image moves use the persisted group, respect its edges and keep the virtual opening text in order', () => {
 const ids = ['direct', 'direct-image', 'ombra', 'lead', 'image', 'tail', 'luce', 'other'];
 const blocks = ids.map((id, sort_order) => ({
  id, sort_order, created_at: '', block_type: id.includes('image') ? 'image' : 'text',
  body: id.includes('image') ? null : id, title: null, editor_notes: null,
 })) as KdpSectionBlock[];
 const section = { id: 'chapter', section_type: 'chapter', body: 'Apertura',
  settings: { editorial_builder_v1: { version: 1, revision: 0,
   subsections: ['ombra', 'luce'].map((id, order) => ({ heading_block_id: id, semantic_id: id, kind: 'heading', order })) } },
 } as unknown as KdpSection;
 const image = blocks[4];
 for(const direction of ['first', 'up', 'last', 'down'] as const) {
  const plan = planEditorialImageMove(section, blocks, image, direction)!;
  assert.equal(plan.placement.subsection_id, 'ombra');
  assert.deepEqual(plan.order, direction === 'up' || direction === 'first'
    ? ['direct','direct-image','ombra','image','lead','tail','luce','other']
    : ['direct','direct-image','ombra','lead','tail','image','luce','other']);
 }
 const start = planEditorialImageMove(section, blocks, blocks[1], 'first')!;
 assert.equal(start.placement.subsection_id, null);
 assert.deepEqual(start.order.slice(0, 3), ['direct-image','direct','ombra']);
 const last = planEditorialImageMove(section, blocks, blocks[1], 'last');
 assert.equal(last, null);
 const reordered = start.order.map((id, sort_order) => ({ ...blocks.find(block => block.id === id)!, sort_order,
  ...(id === 'direct-image' ? { editor_notes: JSON.stringify({ placement: start.placement }) } : {}) }));
 assert.equal(planEditorialImageMove(section, reordered, reordered[0], 'up'), null);
});

test('A converted subsection keeps its virtual opening text with the same subsection on both sides of an image move', () => {
 const blocks = [
  { id: 'ombra', block_type: 'text', sort_order: 0, title: 'Ombra', body: 'Testo di apertura' },
  { id: 'image', block_type: 'image', sort_order: 1, title: null, body: null, editor_notes: null },
 ] as KdpSectionBlock[];
 const section = { id: 'chapter', section_type: 'chapter', body: null,
  settings: { editorial_builder_v1: { version: 1, revision: 0,
   subsections: [{ heading_block_id: 'ombra', semantic_id: 'ombra', kind: 'heading', order: 0 }] } },
 } as unknown as KdpSection;
 const converted = { ...section, settings: { ...section.settings as object, editorial_text_v2: convertEditorialSectionV2(section, blocks) } } as unknown as KdpSection;
 const before = planEditorialImageMove(converted, blocks, blocks[1], 'up')!;
 assert.equal(before.placement.subsection_id, 'ombra');
 assert.equal(before.placement.edge, 'before');
 const placementNotes = JSON.stringify({ placement: before.placement });
 const moved = [{ ...blocks[0] }, { ...blocks[1], editor_notes: placementNotes }];
 before.groups.ombra.source.blocks = [moved[1]];
 const edited = { ...section, settings: { ...section.settings as object,
  editorial_text_v2: { version: 2, groups: { ...convertEditorialSectionV2(section, blocks).groups, ombra: before.groups.ombra } } } } as unknown as KdpSection;
 const after = planEditorialImageMove(edited, moved, moved[1], 'down')!;
 const visible = (nodes: typeof after.groups.ombra.nodes) => nodes.flatMap(node => node.kind === 'block' ? [node.id] :
  node.doc.content.length ? [documentLiteralText(node.doc)] : []);
 assert.deepEqual(visible(before.groups.ombra.nodes), ['image', 'Testo di apertura']);
 assert.deepEqual(visible(after.groups.ombra.nodes), ['Testo di apertura', 'image']);
 assert.equal(after.placement.subsection_id, 'ombra');
});
test('Mixed image/text movement respects subsection boundaries and group moves carry images',()=>{
 const blocks=['h1','t1','img','h2','t2'].map((id,i)=>({id,block_type:id==='img'?'image':'text',body:'text',title:null,created_at:'',sort_order:i}));
 const map={version:1 as const,revision:0,subsections:['h1','h2'].map((id,i)=>({heading_block_id:id,semantic_id:id,kind:'heading' as const,order:i}))};
 assert.deepEqual(planEditorialTextMove(blocks,'img','up',map),['h1','img','t1','h2','t2']);
 assert.deepEqual(planEditorialTextMove(blocks,'img','down',map),blocks.map(b=>b.id));
 assert.deepEqual(planEditorialSubsectionMove(blocks,'h1','down',map),['h2','t2','h1','t1','img']);
});
