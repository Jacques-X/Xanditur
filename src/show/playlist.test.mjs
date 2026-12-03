import test from 'node:test';
import assert from 'node:assert/strict';
import { moveFileAt, refreshSlides, relinkItems, isDeck, addPaths, cleanItem, cleanPresentation, targetIndex, duplicate, expandSlides, firstSlideOf, kindOf, move, remove, update } from './playlist.js';

let n = 0;
const id = () => `id${++n}`;

test('the type comes from the extension, in any case', () => {
  assert.equal(kindOf('/a/Deck.PDF'), 'pdf');
  for (const e of ['jpg', 'JPEG', 'png', 'webp', 'gif']) assert.equal(kindOf(`/a/x.${e}`), 'image');
  for (const e of ['mp4', 'MOV', 'm4v']) assert.equal(kindOf(`/a/x.${e}`), 'video');
  assert.equal(kindOf('/a/x.pptx'), '');
  assert.equal(kindOf('/a/noext'), '');
});

test('added paths keep their order, unsupported ones are reported, nothing else changes', () => {
  const r = addPaths([], ['/a/1.pdf', '/a/notes.txt', '/a/2.png', '', null, '/a/3.mov'], id);
  assert.deepEqual(r.items.map((x) => x.name), ['1.pdf', '2.png', '3.mov']);
  assert.deepEqual(r.skipped, ['/a/notes.txt']);
  assert.equal(r.added.length, 3);
  assert.equal(r.items[2].video.autoplay, true);
  assert.equal(r.items[2].video.atEnd, 'wait');
  const again = addPaths(r.items, ['/a/1.pdf'], id, 1);
  assert.deepEqual(again.items.map((x) => x.name), ['1.pdf', '1.pdf', '2.png', '3.mov'], 'the same file twice is allowed, inserted where asked');
  assert.equal(new Set(again.items.map((x) => x.id)).size, 4);
});

test('move puts the item at the target index', () => {
  const list = ['a', 'b', 'c', 'd'].map((x) => ({ id: x }));
  const ids = (l) => l.map((x) => x.id).join('');
  assert.equal(ids(move(list, 0, 2)), 'bcad');
  assert.equal(ids(move(list, 3, 0)), 'dabc');
  assert.equal(ids(move(list, 1, 1)), 'abcd');
  assert.equal(move(list, -1, 2), list);
  assert.equal(move(list, 0, 9), list);
  assert.equal(move(list, 1.5, 2), list);
  assert.equal(ids(list), 'abcd', 'the input is not changed');
});

test('remove and duplicate', () => {
  const { items } = addPaths([], ['/a/1.mp4', '/a/2.png'], id);
  assert.equal(remove(items, items[0].id).length, 1);
  assert.equal(remove(items, 'nope').length, 2);
  const d = duplicate(update(items, items[0].id, { notes: 'n', video: { loop: true } }), items[0].id, id);
  assert.equal(d.length, 3);
  assert.equal(d[1].name, '1.mp4');
  assert.notEqual(d[1].id, d[0].id);
  assert.equal(d[1].notes, 'n');
  assert.equal(d[1].video.loop, true);
  d[1].video.loop = false;
  assert.equal(d[0].video.loop, true, 'the copy has its own options');
  assert.equal(duplicate(items, 'nope', id), items);
});

test('options are validated when they change', () => {
  const { items } = addPaths([], ['/a/1.mp4', '/a/2.png'], id);
  const v = update(items, items[0].id, { video: { atEnd: 'next', autoplay: false } })[0];
  assert.equal(v.video.atEnd, 'next');
  assert.equal(v.video.autoplay, false);
  assert.equal(update(items, items[0].id, { video: { atEnd: 'explode' } })[0].video.atEnd, 'wait');
  const img = update(items, items[1].id, { auto: '7.4' })[1];
  assert.equal(img.auto, 7);
  assert.equal(update(items, items[1].id, { auto: -5 })[1].auto, 0);
  assert.equal(update(items, items[1].id, { auto: 'x' })[1].auto, 0);
  assert.equal(update(items, items[1].id, { auto: 1e9 })[1].auto, 3600);
});

test('PDF pages become slides once their count is known', () => {
  const { items } = addPaths([], ['/a/d.pdf', '/a/i.png', '/a/v.mp4'], id);
  assert.equal(expandSlides(items).length, 3, 'one slide for a PDF until its pages are known');
  const known = update(items, items[0].id, { pages: 3 });
  const slides = expandSlides(known);
  assert.deepEqual(slides.map((s) => s.title), ['d.pdf · 1/3', 'd.pdf · 2/3', 'd.pdf · 3/3', 'i.png', 'v.mp4']);
  assert.deepEqual(slides.map((s) => s.page), [1, 2, 3, 1, 1]);
  assert.equal(slides[3].video, null);
  assert.equal(slides[4].video.autoplay, true);
  assert.equal(new Set(slides.map((s) => s.key)).size, 5);
  assert.equal(firstSlideOf(known, items[1].id), 3);
  assert.equal(firstSlideOf(known, 'nope'), -1);
});

test('a video has no auto-advance of its own', () => {
  const { items } = addPaths([], ['/a/v.mp4'], id);
  assert.equal(expandSlides([{ ...items[0], auto: 9 }])[0].auto, 0);
});

test('stored data of the wrong shape never breaks reading', () => {
  assert.equal(cleanPresentation(null), null);
  assert.equal(cleanPresentation([]), null);
  assert.equal(cleanPresentation({ name: 'no id' }), null);
  const p = cleanPresentation({
    id: 'p1', name: 5, created: 'x', updated: 3,
    items: [null, 7, { path: 5 }, { path: '/a/x.txt' }, { id: 'k', path: '/a/ok.pdf', pages: -4, auto: 'soon', video: 'bad', notes: 9 }, { id: 'k', path: '/a/ok2.png' }],
  });
  assert.equal(p.name, '');
  assert.equal(p.created, 0);
  assert.equal(p.updated, 3);
  assert.equal(p.items.length, 2);
  assert.equal(p.items[0].pages, 0);
  assert.equal(p.items[0].auto, 0);
  assert.equal(p.items[0].notes, '');
  assert.deepEqual(p.items[0].video, { autoplay: true, loop: false, atEnd: 'wait' });
  assert.notEqual(p.items[0].id, p.items[1].id, 'a repeated id is made unique');
  assert.equal(cleanPresentation({ id: 'p2' }).items.length, 0);
  assert.equal(cleanItem({ path: '/a/x.mp4', video: { autoplay: false, loop: true, atEnd: 'next' } }, 'f').video.atEnd, 'next');
});

test('a dragged row ends up where the pointer leaves it', () => {
  const mids = [10, 30, 50];
  const list = ['a', 'b', 'c'].map((x) => ({ id: x }));
  const drop = (from, y) => move(list, from, targetIndex(mids, from, y)).map((x) => x.id).join('');
  assert.equal(drop(0, 40), 'bac', 'a dragged between b and c');
  assert.equal(drop(0, 90), 'bca', 'below the last row');
  assert.equal(drop(0, 0), 'abc', 'still on top');
  assert.equal(drop(2, 0), 'cab', 'c dragged to the top');
  assert.equal(drop(2, 20), 'acb', 'c dragged between a and b');
  assert.equal(drop(1, 31), 'abc', 'b dropped on its own place');
  assert.equal(targetIndex([], 0, 5), 0);
});

test('refreshSlides takes the notes and options edited while presenting, keeps the slides', () => {
  const items = [{ id: 'a', kind: 'pdf', pages: 2, notes: 'old', auto: 0, name: 'a.pdf', path: '/a.pdf' }, { id: 'b', kind: 'video', notes: '', auto: 0, video: { autoplay: true, loop: false, atEnd: 'wait' }, name: 'b.mp4', path: '/b.mp4' }];
  const slides = expandSlides(items);
  const edited = [{ ...items[0], notes: 'new', auto: 5 }, { ...items[1], notes: 'vid', video: { autoplay: false, loop: true, atEnd: 'next' } }];
  const r = refreshSlides(slides, edited);
  assert.deepEqual(r.map((s) => s.key), slides.map((s) => s.key));
  assert.deepEqual(r.map((s) => s.notes), ['new', 'new', 'vid']);
  assert.equal(r[0].auto, 5);
  assert.equal(r[2].video.loop, true);
  assert.equal(refreshSlides(slides, [])[0], slides[0]);
});

test('decks are set aside for conversion, not skipped', () => {
  let n = 0;
  const r = addPaths([], ['/a/Show.key', '/a/b.pptx', '/a/c.png', '/a/d.txt'], () => `i${n++}`);
  assert.deepEqual(r.decks, ['/a/Show.key', '/a/b.pptx']);
  assert.deepEqual(r.skipped, ['/a/d.txt']);
  assert.equal(r.added.length, 1);
  assert.ok(isDeck('/x/A.KEY') && !isDeck('/x/a.pdf'));
});

test('a converted PDF keeps its source; other items never get one', () => {
  assert.equal(cleanItem({ path: '/data/converted/Show-ab.pdf', source: '/a/Show.key' }, 'i').source, '/a/Show.key');
  assert.equal('source' in cleanItem({ path: '/a/x.png', source: '/a/Show.key' }, 'i'), false);
  assert.equal('source' in cleanItem({ path: '/a/x.pdf', source: '' }, 'i'), false);
});

test('relinkItems moves only missing items that were found, by file name', () => {
  const items = [
    { id: '1', path: '/old/Festa.PDF' }, { id: '2', path: '/old/b.png' }, { id: '3', path: '/here/c.png' },
  ];
  const gone = new Set(['/old/Festa.PDF', '/old/b.png']);
  const r = relinkItems(items, (p) => gone.has(p), { 'festa.pdf': '/new/Festa.PDF', 'c.png': '/new/c.png' });
  assert.equal(r.fixed, 1);
  assert.deepEqual(r.items.map((i) => i.path), ['/new/Festa.PDF', '/old/b.png', '/here/c.png']);
  assert.equal(relinkItems(items, () => false, {}).items, items);
});

test('moveFileAt moves a whole file and keeps the current slide', () => {
  const items = [
    { id: 'a', kind: 'image', path: '/a.png', name: 'a.png', notes: '', auto: 0 },
    { id: 'p', kind: 'pdf', pages: 3, path: '/p.pdf', name: 'p.pdf', notes: '', auto: 0 },
    { id: 'v', kind: 'video', path: '/v.mp4', name: 'v.mp4', notes: '', auto: 0, video: { autoplay: true, loop: false, atEnd: 'wait' } },
  ];
  const slides = expandSlides(items); // a, p1, p2, p3, v
  // Drag the video (slide 4) onto the PDF's 2nd page (slide 2): the video goes before the PDF; p:2 stays current.
  const r = moveFileAt(items, slides, 4, 2, 'p:2');
  assert.deepEqual(r.items.map((i) => i.id), ['a', 'v', 'p']);
  assert.deepEqual(r.slides.map((s) => s.key), ['a:1', 'v:1', 'p:1', 'p:2', 'p:3']);
  assert.equal(r.index, 3);
  // Dragging the image to the right, onto the video: it goes after it.
  assert.deepEqual(moveFileAt(items, slides, 0, 4, 'a:1').items.map((i) => i.id), ['p', 'v', 'a']);
  // Onto a page of its own file: nothing.
  assert.equal(moveFileAt(items, slides, 1, 3, 'a:1'), null);
});
