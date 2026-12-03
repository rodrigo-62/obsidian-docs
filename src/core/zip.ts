// A minimal ZIP writer (stored, no compression): all a .docx needs. Pure TypeScript.

export interface ZipEntry {
	path: string;
	data: string | Uint8Array;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});

export function crc32(data: Uint8Array): number {
	let c = 0xffffffff;
	for (const b of data) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8);
	return (c ^ 0xffffffff) >>> 0;
}

/** Fields of a ZIP header: [value, size in bytes], little-endian. */
function header(fields: [number, 2 | 4][]): Uint8Array {
	const out = new Uint8Array(fields.reduce((n, [, size]) => n + size, 0));
	const view = new DataView(out.buffer);
	let pos = 0;
	for (const [value, size] of fields) {
		if (size === 2) view.setUint16(pos, value, true);
		else view.setUint32(pos, value, true);
		pos += size;
	}
	return out;
}

const UTF8_NAMES = 0x0800;
/** 1980-01-01, the earliest ZIP date: the same input always gives the same file. */
const DOS_DATE = 0x21;

export function zip(entries: ZipEntry[]): Uint8Array<ArrayBuffer> {
	const enc = new TextEncoder();
	const parts: Uint8Array[] = [];
	const directory: Uint8Array[] = [];
	let offset = 0;
	for (const e of entries) {
		const name = enc.encode(e.path);
		const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
		// Shared by the local and the central header: version, flags, method, time, date, crc, sizes, name and extra length.
		const common: [number, 2 | 4][] = [[20, 2], [UTF8_NAMES, 2], [0, 2], [0, 2], [DOS_DATE, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]];
		const local = header([[0x04034b50, 4], ...common]);
		directory.push(header([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), name);
		parts.push(local, name, data);
		offset += local.length + name.length + data.length;
	}
	const dirSize = directory.reduce((n, p) => n + p.length, 0);
	const end = header([[0x06054b50, 4], [0, 2], [0, 2], [entries.length, 2], [entries.length, 2], [dirSize, 4], [offset, 4], [0, 2]]);
	const out = new Uint8Array(offset + dirSize + end.length);
	let pos = 0;
	for (const p of [...parts, ...directory, end]) {
		out.set(p, pos);
		pos += p.length;
	}
	return out;
}
