// "Export to Google Docs": saves the note as a .docx with its comments as real
// comments. Google Docs converts it when it is uploaded, so the plugin needs no
// account access and makes no network requests (DECISIONS F10).

import { writeFile } from 'fs/promises';
import { Component, MarkdownRenderer, MarkdownView, Modal, Notice, Setting, TFile, type App } from 'obsidian';
import { inlineCommentStore } from '../core/commentStore';
import { prepareNote, toDocxThread, type PrepareOptions } from '../core/docExport';
import { writeDocx, type DocxImage } from '../core/docx';
import type FolioPlugin from './main';
import { attachToEnd, readRendered } from './renderedDoc';

const DRIVE_URL = 'https://drive.google.com/drive/my-drive';
/** Names Google Docs knows for fonts that only exist on Linux. */
const GOOGLE_FONTS: Record<string, string> = { 'Liberation Serif': 'Times New Roman', 'Liberation Sans': 'Arial', 'Liberation Mono': 'Courier New' };

/** The parts of Electron used here (Obsidian exposes it on the window). */
interface Electron {
	shell: { showItemInFolder(path: string): void };
	remote: {
		app: { getPath(name: 'downloads'): string };
		dialog: { showSaveDialog(o: { title: string; defaultPath: string; filters: { name: string; extensions: string[] }[] }): Promise<{ canceled: boolean; filePath?: string }> };
	};
}
const electron = (): Electron => (window as unknown as { electron: Electron }).electron;

const IMAGE_TYPES: Record<string, DocxImage['type']> = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif' };
const MIME: Record<string, string> = { svg: 'image/svg+xml' };

/** Read an image of the vault. Formats a .docx can't hold (webp, svg, …) are converted to PNG. Web images aren't downloaded. */
async function loadImage(app: App, img: HTMLImageElement, sourcePath: string): Promise<DocxImage> {
	const src = img.closest('.internal-embed')?.getAttribute('src') ?? '';
	const file = src ? app.metadataCache.getFirstLinkpathDest(src.split('#')[0] as string, sourcePath) : null;
	const missing: DocxImage = { data: null, type: 'png', width: 1, height: 1, alt: img.alt || img.getAttribute('src') || '' };
	if (!(file instanceof TFile)) return missing;
	const ext = file.extension.toLowerCase();
	const bytes = await app.vault.readBinary(file);
	const url = URL.createObjectURL(new Blob([bytes], { type: MIME[ext] ?? '' }));
	try {
		const pic = new Image();
		pic.src = url;
		await pic.decode();
		const natural = { width: pic.naturalWidth || 300, height: pic.naturalHeight || 300 };
		// ![[image.png|300]] sets the displayed width.
		const width = Number(img.getAttribute('width')) || natural.width;
		const size = { width, height: Number(img.getAttribute('height')) || (natural.height * width) / natural.width };
		const type = IMAGE_TYPES[ext];
		if (type) return { data: new Uint8Array(bytes), type, ...size, alt: img.alt };
		const canvas = createEl('canvas');
		Object.assign(canvas, natural);
		canvas.getContext('2d')?.drawImage(pic, 0, 0, natural.width, natural.height);
		const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
		return png ? { data: new Uint8Array(await png.arrayBuffer()), type: 'png', ...size, alt: img.alt } : missing;
	} catch {
		return missing;
	} finally {
		URL.revokeObjectURL(url);
	}
}

export interface GoogleDocsExport {
	data: Uint8Array<ArrayBuffer>;
	threads: number;
	resolvedOmitted: number;
	missingImages: number;
}

/** Build the .docx for the note shown in `view`, including unsaved edits. */
export async function buildGoogleDoc(plugin: FolioPlugin, view: MarkdownView, file: TFile, options: PrepareOptions): Promise<GoogleDocsExport> {
	const { app } = plugin;
	const md = view.getViewData();
	const doc = inlineCommentStore.read(md);
	if (!doc.ok && options.comments) new Notice(`Docs: ${doc.error}. Exporting the text without comments.`);
	const note = prepareNote(md, doc.threads, options);

	const el = createDiv();
	const component = new Component();
	component.load();
	try {
		await MarkdownRenderer.render(app, note.markdown, el, file.path, component);
		const rendered = readRendered(el);
		const images = await Promise.all(rendered.images.map((img) => loadImage(app, img, file.path)));
		const detached = note.threads.map((_, i) => i).filter((i) => !rendered.anchored.has(i));
		attachToEnd(rendered.blocks, detached);
		const page = plugin.docSettings(file);
		const data = writeDocx({
			...rendered,
			images,
			threads: note.threads.map((t, i) => toDocxThread(t, !rendered.anchored.has(i))),
			...(page.enabled ? { font: GOOGLE_FONTS[page.font] ?? page.font, fontSize: page.fontSize } : {}),
		});
		return { data, threads: note.threads.length, resolvedOmitted: note.resolvedOmitted, missingImages: images.filter((i) => !i.data).length };
	} finally {
		component.unload();
	}
}

/** Options first; after saving, the steps that are left to do in Google Drive. */
export class GoogleDocsModal extends Modal {
	private options: PrepareOptions = { comments: true, includeResolved: false };

	constructor(private plugin: FolioPlugin, private view: MarkdownView, private file: TFile) {
		super(plugin.app);
	}

	onOpen(): void {
		const { contentEl } = this;
		this.setTitle('Export to Google Docs');
		contentEl.createEl('p', { text: 'Saves the note as a Word file (.docx), which Google Docs opens with its comments, footnotes and formatting.' });
		new Setting(contentEl)
			.setName('Include comments')
			.setDesc('Turn this off if the people you share the document with should not see them.')
			.addToggle((t) => t.setValue(this.options.comments).onChange((v) => (this.options.comments = v)));
		new Setting(contentEl).setName('Include resolved comments').addToggle((t) => t.setValue(this.options.includeResolved).onChange((v) => (this.options.includeResolved = v)));
		new Setting(contentEl).addButton((b) =>
			b
				.setButtonText('Export')
				.setCta()
				.onClick(async () => {
					b.setDisabled(true);
					try {
						await this.export();
					} catch (e) {
						new Notice(`Docs: could not export the note (${(e as Error).message}).`);
					}
					b.setDisabled(false);
				}),
		);
	}

	private async export(): Promise<void> {
		const result = await buildGoogleDoc(this.plugin, this.view, this.file, this.options);
		const { remote } = electron();
		const { canceled, filePath } = await remote.dialog.showSaveDialog({
			title: 'Export to Google Docs',
			defaultPath: `${remote.app.getPath('downloads')}/${this.file.basename}.docx`,
			filters: [{ name: 'Word document', extensions: ['docx'] }],
		});
		if (canceled || !filePath) return;
		await writeFile(filePath, result.data);
		this.showNextSteps(filePath, result);
	}

	private showNextSteps(path: string, result: GoogleDocsExport): void {
		const { contentEl } = this;
		contentEl.empty();
		this.setTitle('Saved: open it in Google Docs');
		const steps = contentEl.createEl('ol');
		steps.createEl('li', { text: 'Open Google Drive and drag the file into it.' });
		steps.createEl('li', { text: 'Double-click the uploaded file. It opens in Google Docs.' });
		steps.createEl('li', { text: 'To turn it into a regular Google Doc, choose File → Save as Google Docs.' });
		const facts: string[] = [];
		if (this.options.comments) facts.push(`${result.threads} comment thread${result.threads === 1 ? '' : 's'} included${result.resolvedOmitted ? ` (${result.resolvedOmitted} resolved omitted)` : ''}.`);
		if (result.missingImages) facts.push(`${result.missingImages} image${result.missingImages === 1 ? '' : 's'} could not be included (images from the web are not downloaded).`);
		contentEl.createEl('p', { text: [`Saved to ${path}.`, ...facts].join(' ') });
		new Setting(contentEl)
			.addButton((b) => b.setButtonText('Show file').onClick(() => electron().shell.showItemInFolder(path)))
			.addButton((b) =>
				b
					.setButtonText('Open Google Drive')
					.setCta()
					.onClick(() => window.open(DRIVE_URL)),
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export function exportToGoogleDocs(plugin: FolioPlugin, view: MarkdownView): void {
	if (view.file) new GoogleDocsModal(plugin, view, view.file).open();
}
