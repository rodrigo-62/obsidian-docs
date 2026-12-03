// Prepares a note for the Google Docs export: comment markers become tokens
// that survive Markdown rendering, and threads become document comments.
// Pure TypeScript.

import type { DocxThread } from './docx';
import { frontmatterRange } from './mdScan';
import { parseMarkers } from './markers';
import { PRIORITY_LABELS, excerpt, flatView, threadPriority, type Thread, type Threads } from './model';
import { findThreadBlock } from './threadStore';

/** A token: private-use characters around "o" or "c" (open, close) and the thread's number. */
export const TOKEN_SOURCE = '\\ue000([oc])(\\d+)\\ue001';

export interface PreparedNote {
	/** The note's text, ready for rendering: no frontmatter, no comment data, tokens for markers. */
	markdown: string;
	/** The threads to export; a token's number is an index into this. */
	threads: Thread[];
	resolvedOmitted: number;
}

export interface PrepareOptions {
	comments: boolean;
	includeResolved: boolean;
}

export function prepareNote(source: string, threads: Threads, options: PrepareOptions): PreparedNote {
	const md = source.replace(/\r\n/g, '\n');
	const block = findThreadBlock(md);
	const { markers, anchors } = parseMarkers(md, block);
	const end = block ? block.contentEnd : md.length;

	const ids = options.comments ? Object.keys(threads) : [];
	const kept = ids.filter((id) => options.includeResolved || !threads[id]?.resolved);
	// In text order, then the ones whose text is gone.
	const at = (id: string) => anchors.get(id)?.open.from ?? Infinity;
	kept.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
	const index = new Map(kept.map((id, i) => [id, i]));

	let out = '';
	let pos = frontmatterRange(md)?.to ?? 0;
	for (const mk of markers) {
		if (mk.from < pos || mk.to > end) continue;
		out += md.slice(pos, mk.from);
		const a = anchors.get(mk.id);
		const n = index.get(mk.id);
		if (n !== undefined && a && (a.open === mk || a.close === mk)) out += `${mk.kind === 'open' ? 'o' : 'c'}${n}`;
		pos = mk.to;
	}
	out += md.slice(pos, end);
	// Diagrams render as SVG, which the document can't hold: keep their source as code.
	out = out.replace(/^([ \t>]*(?:`{3,}|~{3,}))[ \t]*mermaid\b.*$/gm, '$1');
	return { markdown: out, threads: kept.map((id) => threads[id] as Thread), resolvedOmitted: ids.length - kept.length };
}

/** A thread as document comments. Documents have one level of replies and no priorities, so both are spelled out. */
export function toDocxThread(thread: Thread, detached: boolean): DocxThread {
	const priority = threadPriority(thread);
	const comments = flatView(thread).map(({ comment, chip }, i) => {
		let text = comment.body;
		if (chip) text = `↳ re: “${chip.excerpt}”\n${text}`;
		if (i === 0 && detached) text = `(On text that isn’t in this document: “${excerpt(thread.quote, 200)}”)\n${text}`;
		if (i === 0 && priority !== 'normal') text = `[${PRIORITY_LABELS[priority]} priority]\n${text}`;
		return { date: comment.created, text };
	});
	return { resolved: thread.resolved, comments };
}
