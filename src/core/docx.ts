// Writes a .docx (Office Open XML) from a small document model, with real
// footnotes and threaded comments. Pure TypeScript.

import { zip, type ZipEntry } from './zip';

export interface TextStyle {
	bold?: boolean;
	italic?: boolean;
	strike?: boolean;
	underline?: boolean;
	highlight?: boolean;
	code?: boolean;
	vertical?: 'superscript' | 'subscript';
	link?: string;
}

export type Inline =
	| { kind: 'text'; text: string; style: TextStyle }
	| { kind: 'break' }
	| { kind: 'footnote'; index: number }
	| { kind: 'image'; index: number }
	/** Start or end of the text that comment thread `thread` refers to. */
	| { kind: 'mark'; edge: 'open' | 'close'; thread: number };

export interface Paragraph {
	kind: 'paragraph';
	inlines: Inline[];
	heading?: number;
	variant?: 'quote' | 'code' | 'rule';
	/** Index into `lists`; `level` is the nesting depth, from 0. */
	list?: { index: number; level: number };
	/** Indentation steps (ignored for list items, which are indented by their level). */
	indent?: number;
	align?: 'center' | 'right';
}

export interface Table {
	kind: 'table';
	rows: Block[][][];
}

export type Block = Paragraph | Table;

export interface DocxImage {
	/** null: the image could not be loaded; its alt text is written instead. */
	data: Uint8Array | null;
	type: 'png' | 'jpeg' | 'gif';
	width: number;
	height: number;
	alt: string;
}

export interface DocxComment {
	date: string;
	text: string;
}

export interface DocxThread {
	resolved: boolean;
	/** The first comment, then its replies. */
	comments: DocxComment[];
}

export interface DocxInput {
	blocks: Block[];
	footnotes: Block[][];
	images: DocxImage[];
	/** Every list in the document, in order. */
	lists: { ordered: boolean; start: number }[];
	threads: DocxThread[];
	font?: string;
	/** In points. */
	fontSize?: number;
	/** Shown as the comments' author. */
	author?: string;
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS =
	`xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"` +
	' xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"' +
	' xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" mc:Ignorable="w14 w15"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const CODE_FONT = 'Courier New';
/** One indentation step, in twentieths of a point (half an inch). */
const STEP = 720;
/** Width of the text on an A4 page with one-inch margins. */
const TEXT_WIDTH = 9026;
const MAX_IMAGE_PX = 600;
const MAX_LEVEL = 8;

/** Escapes text for XML and drops characters XML 1.0 can't hold. */
export function xmlEscape(s: string): string {
	return s
		.replace(/[^\t\n\r -퟿-�\u{10000}-\u{10ffff}]/gu, '')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

const textXml = (s: string): string => `<w:t xml:space="preserve">${xmlEscape(s)}</w:t>`;

/** The relationships (links, images) of one part of the package. */
class Rels {
	private items: string[] = [];
	add(type: string, target: string, external = false): string {
		const id = `rId${this.items.length + 1}`;
		this.items.push(`<Relationship Id="${id}" Type="${type}" Target="${xmlEscape(target)}"${external ? ' TargetMode="External"' : ''}/>`);
		return id;
	}
	xml(): string {
		return `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.items.join('')}</Relationships>`;
	}
}

function runProps(s: TextStyle): string {
	// The schema fixes the order of these elements.
	const p =
		(s.code ? `<w:rFonts w:ascii="${CODE_FONT}" w:hAnsi="${CODE_FONT}" w:cs="${CODE_FONT}"/>` : '') +
		(s.bold ? '<w:b/>' : '') +
		(s.italic ? '<w:i/>' : '') +
		(s.strike ? '<w:strike/>' : '') +
		(s.link ? '<w:color w:val="1155CC"/>' : '') +
		(s.highlight ? '<w:highlight w:val="yellow"/>' : '') +
		(s.underline || s.link ? '<w:u w:val="single"/>' : '') +
		(s.vertical ? `<w:vertAlign w:val="${s.vertical}"/>` : '');
	return p && `<w:rPr>${p}</w:rPr>`;
}

export function writeDocx(doc: DocxInput): Uint8Array<ArrayBuffer> {
	const files: ZipEntry[] = [];
	const docRels = new Rels();
	const noteRels = new Rels();
	const author = xmlEscape(doc.author ?? 'Author');

	// Word numbers comments across threads; every comment of a thread has the same range.
	let nextComment = 0;
	const commentIds = doc.threads.map((t) => t.comments.map(() => nextComment++));

	const imageTargets = doc.images.map((img, i) => {
		if (!img.data) return null;
		const target = `media/image${i + 1}.${img.type}`;
		files.push({ path: `word/${target}`, data: img.data });
		return target;
	});
	let drawingId = 0;

	const imageXml = (index: number, rels: Rels): string => {
		const img = doc.images[index];
		const target = imageTargets[index];
		if (!img || !target) return `<w:r>${textXml(`[image${img?.alt ? `: ${img.alt}` : ''}]`)}</w:r>`;
		const scale = Math.min(1, MAX_IMAGE_PX / img.width);
		const cx = Math.max(1, Math.round(img.width * scale * 9525));
		const cy = Math.max(1, Math.round(img.height * scale * 9525));
		const id = ++drawingId;
		const rel = rels.add(`${R}/image`, target);
		const a = 'http://schemas.openxmlformats.org/drawingml/2006/main';
		const pic = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
		const props = `id="${id}" name="Image ${id}" descr="${xmlEscape(img.alt)}"`;
		return (
			`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr ${props}/>` +
			`<a:graphic xmlns:a="${a}"><a:graphicData uri="${pic}"><pic:pic xmlns:pic="${pic}"><pic:nvPicPr><pic:cNvPr ${props}/><pic:cNvPicPr/></pic:nvPicPr>` +
			`<pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
			`<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
			'</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
		);
	};

	const inlineXml = (x: Inline, rels: Rels): string => {
		switch (x.kind) {
			case 'text': {
				const run = `<w:r>${runProps(x.style)}${textXml(x.text)}</w:r>`;
				return x.style.link ? `<w:hyperlink r:id="${rels.add(`${R}/hyperlink`, x.style.link, true)}">${run}</w:hyperlink>` : run;
			}
			case 'break':
				return '<w:r><w:br/></w:r>';
			case 'footnote':
				return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${x.index + 1}"/></w:r>`;
			case 'image':
				return imageXml(x.index, rels);
			case 'mark': {
				const ids = commentIds[x.thread] ?? [];
				if (x.edge === 'open') return ids.map((id) => `<w:commentRangeStart w:id="${id}"/>`).join('');
				return ids.map((id) => `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>`).join('');
			}
		}
	};

	const paragraphXml = (p: Paragraph, rels: Rels, prefix = ''): string => {
		const style = p.heading ? `Heading${p.heading}` : p.variant === 'quote' ? 'Quote' : p.variant === 'code' ? 'Code' : '';
		const props =
			(style ? `<w:pStyle w:val="${style}"/>` : '') +
			(p.list ? `<w:numPr><w:ilvl w:val="${Math.min(MAX_LEVEL, p.list.level)}"/><w:numId w:val="${p.list.index + 1}"/></w:numPr>` : '') +
			(p.variant === 'rule' ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="AAAAAA"/></w:pBdr>' : '') +
			(p.indent && !p.list ? `<w:ind w:left="${p.indent * STEP}"/>` : '') +
			(p.align ? `<w:jc w:val="${p.align}"/>` : '');
		return `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${prefix}${p.inlines.map((x) => inlineXml(x, rels)).join('')}</w:p>`;
	};

	const tableXml = (t: Table, rels: Rels): string => {
		const columns = Math.max(1, ...t.rows.map((r) => r.length));
		const width = Math.floor(TEXT_WIDTH / columns);
		const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="AAAAAA"/>`;
		const cell = (blocks: Block[]) =>
			// A cell must end with a paragraph.
			`<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${blocksXml(blocks, rels)}${blocks[blocks.length - 1]?.kind === 'paragraph' ? '' : '<w:p/>'}</w:tc>`;
		const rows = t.rows.map((r) => `<w:tr>${Array.from({ length: columns }, (_, i) => cell(r[i] ?? [])).join('')}</w:tr>`).join('');
		return (
			`<w:tbl><w:tblPr><w:tblW w:w="${width * columns}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders></w:tblPr>` +
			`<w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(columns)}</w:tblGrid>${rows}</w:tbl>`
		);
	};

	const blocksXml = (blocks: Block[], rels: Rels): string =>
		blocks
			// Tables in a row would merge into one without a paragraph between them.
			.map((b, i) => (b.kind === 'paragraph' ? paragraphXml(b, rels) : tableXml(b, rels) + (blocks[i + 1]?.kind === 'table' ? '<w:p/>' : '')))
			.join('');

	const body = blocksXml(doc.blocks, docRels);
	const lastIsTable = doc.blocks[doc.blocks.length - 1]?.kind === 'table';
	files.push({
		path: 'word/document.xml',
		data:
			`${XML}<w:document ${NS}><w:body>${body}${lastIsTable || !body ? '<w:p/>' : ''}` +
			'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>',
	});

	const noteMark = '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>';
	const notes = doc.footnotes.map((blocks, i) => {
		const first = blocks[0];
		const content = first?.kind === 'paragraph' ? paragraphXml(first, noteRels, noteMark) + blocksXml(blocks.slice(1), noteRels) : `<w:p>${noteMark}</w:p>${blocksXml(blocks, noteRels)}`;
		return `<w:footnote w:id="${i + 1}">${content}${blocks.length > 1 && blocks[blocks.length - 1]?.kind === 'table' ? '<w:p/>' : ''}</w:footnote>`;
	});
	files.push({
		path: 'word/footnotes.xml',
		data:
			`${XML}<w:footnotes ${NS}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>` +
			`<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${notes.join('')}</w:footnotes>`,
	});

	// Replies are tied to the first comment of their thread through the id of each comment's last paragraph.
	const paraId = (comment: number) => (comment + 1).toString(16).toUpperCase().padStart(8, '0');
	let comments = '';
	let extended = '';
	doc.threads.forEach((t, ti) => {
		const ids = commentIds[ti] as number[];
		t.comments.forEach((c, ci) => {
			const id = ids[ci] as number;
			const lines = c.text.replace(/\r/g, '').split('\n');
			const paragraphs = lines.map((l, i) => `<w:p${i === lines.length - 1 ? ` w14:paraId="${paraId(id)}"` : ''}><w:r>${textXml(l)}</w:r></w:p>`);
			const date = c.date ? ` w:date="${xmlEscape(c.date)}"` : '';
			comments += `<w:comment w:id="${id}" w:author="${author}"${date} w:initials="${xmlEscape((doc.author ?? 'Author').slice(0, 1))}">${paragraphs.join('')}</w:comment>`;
			extended += `<w15:commentEx w15:paraId="${paraId(id)}"${ci > 0 ? ` w15:paraIdParent="${paraId(ids[0] as number)}"` : ''} w15:done="${t.resolved ? 1 : 0}"/>`;
		});
	});
	files.push({ path: 'word/comments.xml', data: `${XML}<w:comments ${NS}>${comments}</w:comments>` });
	files.push({ path: 'word/commentsExtended.xml', data: `${XML}<w15:commentsEx ${NS}>${extended}</w15:commentsEx>` });
	files.push({ path: 'word/styles.xml', data: stylesXml(doc.font || 'Arial', doc.fontSize ?? 11) });
	files.push({ path: 'word/numbering.xml', data: numberingXml(doc.lists) });

	for (const name of ['styles', 'numbering', 'footnotes', 'comments']) docRels.add(`${R}/${name}`, `${name}.xml`);
	docRels.add('http://schemas.microsoft.com/office/2011/relationships/commentsExtended', 'commentsExtended.xml');
	const rootRels = new Rels();
	rootRels.add(`${R}/officeDocument`, 'word/document.xml');
	files.push({ path: 'word/_rels/document.xml.rels', data: docRels.xml() }, { path: 'word/_rels/footnotes.xml.rels', data: noteRels.xml() }, { path: '_rels/.rels', data: rootRels.xml() });

	const part = (name: string, type = name) => `<Override PartName="/word/${name}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`;
	const types =
		`${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
		'<Default Extension="xml" ContentType="application/xml"/>' +
		['png', 'jpeg', 'gif'].map((t) => `<Default Extension="${t}" ContentType="image/${t}"/>`).join('') +
		part('document', 'document.main') +
		['styles', 'numbering', 'footnotes', 'comments', 'commentsExtended'].map((n) => part(n)).join('') +
		'</Types>';
	return zip([{ path: '[Content_Types].xml', data: types }, ...files]);
}

function stylesXml(font: string, size: number): string {
	const f = xmlEscape(font);
	const half = Math.round(size * 2);
	// Heading sizes relative to the text, close to Google Docs' defaults.
	const heading = (n: number, scale: number) =>
		`<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>` +
		`<w:pPr><w:keepNext/><w:spacing w:before="${n < 3 ? 360 : 280}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr>${n > 3 ? '<w:b/>' : ''}<w:sz w:val="${Math.round(half * scale)}"/></w:rPr></w:style>`;
	return (
		`${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}" w:eastAsia="${f}"/><w:sz w:val="${half}"/></w:rPr></w:rPrDefault>` +
		'<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
		'<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
		[1.8, 1.45, 1.27, 1.1, 1, 1].map((s, i) => heading(i + 1, s)).join('') +
		'<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="555555"/></w:rPr></w:style>' +
		`<w:style w:type="paragraph" w:customStyle="1" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F3F3F3"/></w:pPr>` +
		`<w:rPr><w:rFonts w:ascii="${CODE_FONT}" w:hAnsi="${CODE_FONT}" w:cs="${CODE_FONT}"/></w:rPr></w:style></w:styles>`
	);
}

function numberingXml(lists: DocxInput['lists']): string {
	const levels = (ordered: boolean) =>
		Array.from({ length: MAX_LEVEL + 1 }, (_, i) => {
			const format = ordered ? (['decimal', 'lowerLetter', 'lowerRoman'][i % 3] as string) : 'bullet';
			const text = ordered ? `%${i + 1}.` : (['●', '○', '■'][i % 3] as string);
			return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(i + 1) * STEP}" w:hanging="360"/></w:pPr></w:lvl>`;
		}).join('');
	const abstract = [true, false].map((o, i) => `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="hybridMultilevel"/>${levels(o)}</w:abstractNum>`).join('');
	// Each ordered list restarts its own numbering.
	const nums = lists
		.map((l, i) => {
			const restart = Array.from({ length: MAX_LEVEL + 1 }, (_, lv) => `<w:lvlOverride w:ilvl="${lv}"><w:startOverride w:val="${l.start}"/></w:lvlOverride>`).join('');
			return `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${l.ordered ? 0 : 1}"/>${l.ordered ? restart : ''}</w:num>`;
		})
		.join('');
	return `${XML}<w:numbering ${NS}>${abstract}${nums}</w:numbering>`;
}
