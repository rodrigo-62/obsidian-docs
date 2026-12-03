// Turns a note rendered by Obsidian (HTML) into the document model of core/docx.

import type { Block, Inline, Paragraph, TextStyle } from '../core/docx';
import { TOKEN_SOURCE } from '../core/docExport';

export interface RenderedDoc {
	blocks: Block[];
	footnotes: Block[][];
	lists: { ordered: boolean; start: number }[];
	images: HTMLImageElement[];
	/** Threads whose commented text is in the document. */
	anchored: Set<number>;
}

/** Interface elements of rendered notes, and footnote definitions (read where they are referenced). */
const SKIP =
	'svg, button, style, script, .embed-title, .markdown-embed-link, .callout-icon, .callout-fold, .collapse-indicator, .heading-collapse-indicator, .list-bullet, .frontmatter, .frontmatter-container, .metadata-container, .mod-header, .footnote-backref, section.footnotes';
const BLOCK_TAGS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DETAILS', 'SUMMARY', 'FIGURE', 'DL', 'DT', 'DD']);
const INLINE_STYLES: Record<string, TextStyle> = {
	STRONG: { bold: true },
	B: { bold: true },
	EM: { italic: true },
	I: { italic: true },
	DEL: { strike: true },
	S: { strike: true },
	U: { underline: true },
	MARK: { highlight: true },
	CODE: { code: true },
	KBD: { code: true },
	SUP: { vertical: 'superscript' },
	SUB: { vertical: 'subscript' },
};

type ParagraphProps = Omit<Paragraph, 'kind' | 'inlines'>;
type Mark = Extract<Inline, { kind: 'mark' }>;

interface Context {
	style: TextStyle;
	props: ParagraphProps;
	/** Number of lists around this element. */
	depth: number;
	pre: boolean;
}

const hasContent = (x: Inline): boolean => x.kind === 'footnote' || x.kind === 'image' || (x.kind === 'text' && x.text.trim() !== '');
const PLAIN: Context = { style: {}, props: {}, depth: 0, pre: false };

export function readRendered(root: HTMLElement): RenderedDoc {
	const lists: RenderedDoc['lists'] = [];
	const images: HTMLImageElement[] = [];
	const footnotes: Block[][] = [];
	const definitions = new Map<string, HTMLElement>();
	root.querySelectorAll<HTMLElement>('section.footnotes li[id]').forEach((li) => definitions.set(li.id, li));
	const usedDefinitions = new Set<string>();

	let out: Block[] = [];
	let current: Inline[] = [];
	/** Comment edges met where there is no text to attach them to; they go to the next paragraph. */
	let pending: Mark[] = [];
	/** List number or bullet for the next paragraph only. */
	let item: ParagraphProps['list'];

	const flush = (props: ParagraphProps, keepEmpty = false): void => {
		while (current.length) {
			const last = current[current.length - 1] as Inline;
			if (last.kind === 'text' && !props.variant) last.text = last.text.replace(/[ \t\n]+$/, '');
			if (last.kind === 'break' || (last.kind === 'text' && !last.text)) current.pop();
			else break;
		}
		if (current.some(hasContent) || keepEmpty) {
			out.push({ kind: 'paragraph', ...props, ...(item ? { list: item } : {}), inlines: [...pending, ...current] });
			pending = [];
			item = undefined;
		} else pending.push(...current.filter((x): x is Mark => x.kind === 'mark'));
		current = [];
	};

	const addText = (text: string, ctx: Context): void => {
		const push = (s: string): void => {
			if (ctx.pre) {
				s.split('\n').forEach((line, i) => {
					if (i > 0) current.push({ kind: 'break' });
					if (line) current.push({ kind: 'text', text: line, style: ctx.style });
				});
				return;
			}
			let t = s.replace(/[ \t\r\n\f]+/g, ' ');
			const last = [...current].reverse().find((x) => x.kind !== 'mark');
			if (!last || last.kind === 'break' || (last.kind === 'text' && last.text.endsWith(' '))) t = t.replace(/^ /, '');
			if (t) current.push({ kind: 'text', text: t, style: ctx.style });
		};
		let pos = 0;
		for (const m of text.matchAll(new RegExp(TOKEN_SOURCE, 'g'))) {
			push(text.slice(pos, m.index));
			current.push({ kind: 'mark', edge: m[1] === 'o' ? 'open' : 'close', thread: Number(m[2]) });
			pos = m.index + m[0].length;
		}
		push(text.slice(pos));
	};

	/** Read an element into blocks of its own (table cells, footnotes). */
	const readSeparately = (el: HTMLElement, ctx: Context): Block[] => {
		const saved = { out, current, item };
		out = [];
		current = [];
		item = undefined;
		children(el, ctx);
		flush(ctx.props);
		const blocks = out;
		({ out, current, item } = saved);
		return blocks;
	};

	const footnote = (id: string): boolean => {
		const def = definitions.get(id);
		if (!def) return false;
		const savedPending = pending;
		pending = [];
		const marks: Mark[] = [];
		const take = (blocks: Block[]): void => {
			for (const b of blocks) {
				if (b.kind === 'table') b.rows.forEach((r) => r.forEach(take));
				else
					b.inlines = b.inlines.filter((x) => {
						if (x.kind === 'mark') marks.push(x);
						return x.kind !== 'mark';
					});
			}
		};
		const index = footnotes.push([]) - 1;
		const blocks = readSeparately(def, PLAIN);
		take(blocks);
		marks.push(...pending);
		pending = savedPending;
		footnotes[index] = blocks;
		// Comments can't be inside footnotes: they move to the footnote's number.
		const own = usedDefinitions.has(id) ? [] : marks;
		usedDefinitions.add(id);
		current.push(...own.filter((m) => m.edge === 'open'), { kind: 'footnote', index }, ...own.filter((m) => m.edge === 'close'));
		return true;
	};

	const children = (el: Element, ctx: Context): void => el.childNodes.forEach((n) => node(n, ctx));

	const node = (n: Node, ctx: Context): void => {
		if (n.nodeType === 3) addText(n.textContent ?? '', ctx);
		else if (n.nodeType === 1) element(n as HTMLElement, ctx);
	};

	const element = (el: HTMLElement, ctx: Context): void => {
		if (el.matches(SKIP)) return;
		const tag = el.tagName;
		if (tag === 'BR') {
			current.push({ kind: 'break' });
			return;
		}
		if (tag === 'IMG') {
			current.push({ kind: 'image', index: images.push(el as HTMLImageElement) - 1 });
			return;
		}
		if (tag === 'HR') {
			flush(ctx.props);
			flush({ variant: 'rule' }, true);
			return;
		}
		if (el.matches('.math')) {
			const tex = el.querySelector('[data-latex]')?.getAttribute('data-latex') ?? el.textContent ?? '';
			const block = el.matches('.math-block');
			if (block) flush(ctx.props);
			addText(tex, { ...ctx, style: { ...ctx.style, code: true } });
			if (block) flush({ ...ctx.props, align: 'center' });
			return;
		}
		if (el.matches('sup.footnote-ref')) {
			const href = el.querySelector('a')?.getAttribute('href') ?? '';
			if (!footnote(href.slice(1))) children(el, { ...ctx, style: { ...ctx.style, vertical: 'superscript' } });
			return;
		}
		if (tag === 'TABLE') {
			flush(ctx.props);
			const rows = [...el.querySelectorAll('tr')].filter((r) => r.closest('table') === el);
			const table: Block = {
				kind: 'table',
				rows: rows.map((r) =>
					[...r.children].map((c) => {
						const align = c.getAttribute('align');
						const props: ParagraphProps = align === 'center' || align === 'right' ? { align } : {};
						return readSeparately(c as HTMLElement, { ...PLAIN, style: c.tagName === 'TH' ? { bold: true } : {}, props });
					}),
				),
			};
			out.push(table);
			return;
		}
		if (tag === 'A') {
			// Links into the vault lead nowhere outside it: keep their text only.
			const href = el.getAttribute('href') ?? '';
			const link = el.matches('.external-link') && /^(https?|mailto):/i.test(href) ? href.replace(/(?:|%EE%80%80)[oc]\d+(?:|%EE%80%81)/gi, '') : undefined;
			children(el, link ? { ...ctx, style: { ...ctx.style, link } } : ctx);
			return;
		}
		if (tag === 'INPUT') {
			if (el.matches('.task-list-item-checkbox')) addText(el.hasAttribute('checked') ? '☑ ' : '☐ ', ctx);
			return;
		}
		if (!BLOCK_TAGS.has(tag)) {
			const style = INLINE_STYLES[tag];
			children(el, style ? { ...ctx, style: { ...ctx.style, ...style } } : ctx);
			return;
		}
		flush(ctx.props);
		const inner: Context = { ...ctx, props: { ...ctx.props } };
		if (/^H\d$/.test(tag)) inner.props.heading = Number(tag[1]);
		else if (tag === 'UL' || tag === 'OL') {
			inner.depth++;
			inner.props.indent = (ctx.props.indent ?? 0) + 1;
			const index = lists.push({ ordered: tag === 'OL', start: Number(el.getAttribute('start') ?? 1) }) - 1;
			for (const li of [...el.children]) {
				// Task items show their checkbox instead of a bullet.
				item = li.matches('.task-list-item') ? undefined : { index, level: inner.depth - 1 };
				element(li as HTMLElement, inner);
				item = undefined;
			}
			return;
		} else if (tag === 'BLOCKQUOTE') Object.assign(inner.props, { variant: 'quote', indent: (ctx.props.indent ?? 0) + 1 });
		else if (el.matches('.callout')) inner.props.indent = (ctx.props.indent ?? 0) + 1;
		else if (el.matches('.callout-title')) inner.style = { ...ctx.style, bold: true };
		else if (tag === 'PRE') {
			inner.pre = true;
			inner.props.variant = 'code';
		}
		children(el, inner);
		flush(inner.props);
	};

	children(root, PLAIN);
	flush({});
	if (pending.length) {
		const last = out[out.length - 1];
		if (last?.kind === 'paragraph') last.inlines.push(...pending);
	}
	return { blocks: out, footnotes, lists, images, anchored: keepPairs(out) };
}

function eachParagraph(blocks: Block[], fn: (p: Paragraph) => void): void {
	for (const b of blocks) {
		if (b.kind === 'paragraph') fn(b);
		else b.rows.forEach((r) => r.forEach((c) => eachParagraph(c, fn)));
	}
}

/** Drops comment edges without a partner (one end was in text that isn't displayed) and returns the threads that remain. */
function keepPairs(blocks: Block[]): Set<number> {
	const opened = new Set<number>();
	const paired = new Set<number>();
	eachParagraph(blocks, (p) => {
		for (const x of p.inlines) {
			if (x.kind !== 'mark') continue;
			if (x.edge === 'open') opened.add(x.thread);
			else if (opened.has(x.thread)) paired.add(x.thread);
		}
	});
	eachParagraph(blocks, (p) => (p.inlines = p.inlines.filter((x) => x.kind !== 'mark' || paired.has(x.thread))));
	return paired;
}

/** Attach threads that have no text of their own to the document's last paragraph. */
export function attachToEnd(blocks: Block[], threads: number[]): void {
	if (!threads.length) return;
	let last = [...blocks].reverse().find((b): b is Paragraph => b.kind === 'paragraph' && b.inlines.some(hasContent));
	if (!last) {
		last = { kind: 'paragraph', inlines: [{ kind: 'text', text: ' ', style: {} }] };
		blocks.push(last);
	}
	last.inlines.unshift(...threads.map((thread): Mark => ({ kind: 'mark', edge: 'open', thread })));
	last.inlines.push(...threads.map((thread): Mark => ({ kind: 'mark', edge: 'close', thread })));
}
