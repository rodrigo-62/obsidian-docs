// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { prepareNote, toDocxThread } from '../src/core/docExport';
import { writeDocx, xmlEscape, type Inline, type Paragraph } from '../src/core/docx';
import type { Thread } from '../src/core/model';
import { crc32, zip } from '../src/core/zip';
import { attachToEnd, readRendered } from '../src/obsidian/renderedDoc';

const thread = (body: string, extra: Partial<Thread> = {}): Thread => ({
	quote: 'q',
	created: '2026-11-01T08:00:00Z',
	resolved: false,
	comments: [{ id: 'a1', parent: null, created: '2026-11-01T08:00:00Z', body }],
	...extra,
});
const O = (n: number) => `o${n}`;
const C = (n: number) => `c${n}`;
const read = (html: string) => {
	const el = document.createElement('div');
	el.innerHTML = html;
	return readRendered(el);
};
const show = (xs: Inline[]) => xs.map((x) => (x.kind === 'text' ? x.text : x.kind === 'mark' ? `${x.edge === 'open' ? '<' : '>'}${x.thread}` : `{${x.kind}}`)).join('');
const para = (b: unknown) => b as Paragraph;
/** The files of a stored (uncompressed) zip. */
function unzip(data: Uint8Array): Record<string, string> {
	const v = new DataView(data.buffer);
	const out: Record<string, string> = {};
	let p = 0;
	while (v.getUint32(p, true) === 0x04034b50) {
		const size = v.getUint32(p + 18, true);
		const name = v.getUint16(p + 26, true);
		const text = (a: number, n: number) => new TextDecoder().decode(data.subarray(a, a + n));
		out[text(p + 30, name)] = text(p + 30 + name, size);
		p += 30 + name + size;
	}
	return out;
}

describe('zip', () => {
	it('computes standard checksums and round-trips', () => {
		expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
		expect(unzip(zip([{ path: 'a/é.txt', data: 'olá' }, { path: 'b', data: '' }]))).toEqual({ 'a/é.txt': 'olá', b: '' });
	});
});

describe('prepareNote', () => {
	const md = '---\ndocs: true\n---\nOne <!--c:aaaa-->two<!--/c:aaaa--> ​<!--c:bbbb-->three<!--/c:bbbb-->.\n\n`<!--c:aaaa-->`\n\n<!--docs:threads\n{}\n-->\n';
	const threads = { gone: thread('z'), bbbb: thread('y', { resolved: true }), aaaa: thread('x') };
	it('replaces markers with tokens, in text order, and drops metadata', () => {
		const r = prepareNote(md, threads, { comments: true, includeResolved: false });
		expect(r.markdown).toBe(`One ${O(0)}two${C(0)} three.\n\n\`<!--c:aaaa-->\``);
		expect(r.threads.map((t) => t.comments[0]!.body)).toEqual(['x', 'z']);
		expect(r.resolvedOmitted).toBe(1);
	});
	it('leaves no trace of comments when they are off', () => {
		const r = prepareNote(md, threads, { comments: false, includeResolved: true });
		expect(r.markdown).not.toContain('');
		expect(r.threads).toEqual([]);
	});
});

describe('readRendered', () => {
	it('keeps styles, marks and paragraphs apart', () => {
		const r = read(`<h2>${O(0)}Head</h2><p>a <strong>b${C(0)}</strong><br>\nc <a class="internal-link" href="N">n</a></p>`);
		expect(r.blocks.map((b) => show(para(b).inlines))).toEqual(['<0Head', 'a b>0{break}c n']);
		expect(para(r.blocks[0]).heading).toBe(2);
		expect([...r.anchored]).toEqual([0]);
	});
	it('drops a mark whose partner is missing', () => {
		const r = read(`<p>a ${O(3)}b</p>`);
		expect(show(para(r.blocks[0]).inlines)).toBe('a b');
		expect(r.anchored.size).toBe(0);
	});
	it('reads nested lists, tasks and tables', () => {
		const r = read('<ul><li>a<ol start="3"><li>b</li></ol></li><li class="task-list-item"><input class="task-list-item-checkbox" checked="">c</li></ul><table><tr><th>h</th></tr><tr><td align="right">1</td></tr></table>');
		expect(r.lists).toEqual([{ ordered: false, start: 1 }, { ordered: true, start: 3 }]);
		expect(r.blocks.slice(0, 3).map((b) => [show(para(b).inlines), para(b).list])).toEqual([
			['a', { index: 0, level: 0 }],
			['b', { index: 1, level: 1 }],
			['☑ c', undefined],
		]);
		expect(r.blocks[3]).toMatchObject({ kind: 'table', rows: [[[{ inlines: [{ text: 'h', style: { bold: true } }] }]], [[{ align: 'right' }]]] });
	});
	it('makes real footnotes and moves their comments to the number', () => {
		const r = read(`<p>x<sup class="footnote-ref"><a href="#fn-1">[1]</a></sup></p><section class="footnotes"><ol><li id="fn-1"><p>no${O(0)}te${C(0)}<a class="footnote-backref">↩</a></p></li></ol></section>`);
		expect(r.blocks.map((b) => show(para(b).inlines))).toEqual(['x<0{footnote}>0']);
		expect(show(para(r.footnotes[0]![0]).inlines)).toBe('note');
	});
	it('keeps code lines', () => {
		const r = read('<pre><code>a\n  b\n</code><button>copy</button></pre>');
		expect(show(para(r.blocks[0]).inlines)).toBe('a{break}  b');
	});
});

describe('writeDocx', () => {
	it('escapes text', () => expect(xmlEscape('a<b>&"\u0001\ud800x😀')).toBe('a&lt;b&gt;&amp;&quot;x😀'));

	it('writes threaded comments that all parts agree on', () => {
		const t = thread('root', { priority: 'high' });
		t.comments.push({ id: 'a2', parent: 'a1', created: '2026-11-02T08:00:00Z', body: 'reply\nline 2' });
		const r = read(`<p>a ${O(0)}b${C(0)}</p>`);
		attachToEnd(r.blocks, [1]);
		const files = unzip(writeDocx({ ...r, images: [], threads: [toDocxThread(t, false), toDocxThread(thread('lost', { resolved: true }), true)] }));
		const doc = files['word/document.xml']!;
		for (const id of [0, 1, 2]) for (const tag of ['commentRangeStart', 'commentRangeEnd', 'commentReference']) expect(doc).toContain(`<w:${tag} w:id="${id}"/>`);
		expect(files['word/comments.xml']).toContain('[High priority]');
		expect(files['word/comments.xml']).toContain('isn’t in this document: “q”');
		expect(files['word/commentsExtended.xml']).toContain('w15:paraId="00000002" w15:paraIdParent="00000001" w15:done="0"');
		expect(files['word/commentsExtended.xml']).toContain('w15:paraId="00000003" w15:done="1"');
	});
});
