// JavaScript side of tests/oracle.rs. A record is: u8 mode, u8 filter, u16 stride, u32 count, u32 encoded length,
// the encoded bytes, then count * stride expected bytes.
//   check <decoder> <records>                   decode every record with the JS decoder and compare
//   make  <decoder> <records> <encoder> <glbs>  write records from the JS encoder and from .glb files (both optional)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MODES = ['ATTRIBUTES', 'TRIANGLES', 'INDICES'];
const FILTERS = ['NONE', 'OCTAHEDRAL', 'QUATERNION', 'EXPONENTIAL'];
const [cmd, decoderPath, file, encoderPath, glbDir] = process.argv.slice(2);
const load = async (p, name, query = '') => {
	const m = (await import(pathToFileURL(p) + query))[name];
	await m.ready;
	return m;
};
const decoder = await load(decoderPath, 'MeshoptDecoder');
const decode = (enc, count, stride, mode, filter, with_ = decoder) => {
	const out = new Uint8Array(count * stride);
	with_.decodeGltfBuffer(out, count, stride, enc, MODES[mode], FILTERS[filter]);
	return out;
};

// Codec v1, probed with one element of 0x80000000 rotated right by 1. Decoders older than meshoptimizer 0.23 refuse it;
// the 0.25 SIMD build rotates with a sign-extending shift, so v1 is then checked against its own scalar build.
const v1Decoder = async () => {
	const probe = Uint8Array.from([0xa1, 0xff, 0, 0, 0, 0x80, ...new Array(23).fill(0), 0x12]);
	const right = (d) => new Uint32Array(decode(probe, 1, 4, 0, 0, d).buffer)[0] === 0x40000000;
	try {
		if (right(decoder)) return decoder;
	} catch {
		return null;
	}
	const validate = WebAssembly.validate;
	WebAssembly.validate = () => false;
	const scalar = await load(decoderPath, 'MeshoptDecoder', '?scalar');
	WebAssembly.validate = validate;
	console.log('note: this decoder rotates codec v1 xor deltas wrongly; using its scalar build for v1');
	return right(scalar) ? scalar : null;
};

if (cmd === 'check') {
	const v1 = await v1Decoder();
	const b = fs.readFileSync(file);
	let at = 0, n = 0, bad = 0, skipped = 0;
	while (at < b.length) {
		const [mode, filter, stride, count, len] = [b[at], b[at + 1], b.readUInt16LE(at + 2), b.readUInt32LE(at + 4), b.readUInt32LE(at + 8)];
		const enc = b.subarray(at + 12, at + 12 + len);
		const want = b.subarray(at + 12 + len, at + 12 + len + count * stride);
		at += 12 + len + count * stride;
		n++;
		if (enc[0] === 0xa1 && !v1) {
			skipped++;
			continue;
		}
		let why = '';
		try {
			const got = decode(enc, count, stride, mode, filter, enc[0] === 0xa1 ? v1 : decoder);
			const i = got.findIndex((x, i) => x !== want[i]);
			if (i >= 0) why = `byte ${i} (element ${Math.floor(i / stride)}) is ${got[i]}, kiln has ${want[i]}`;
		} catch (e) {
			why = e.message;
		}
		if (why && bad++ < 20) console.error(`record ${n}: ${MODES[mode]} ${FILTERS[filter]} ${count} x ${stride}: ${why}`);
	}
	console.log(`${n} records, ${bad} differ${skipped ? `, ${skipped} skipped: this decoder has no codec v1` : ''}`);
	process.exit(bad ? 1 : 0);
}

const out = fs.openSync(file, 'w');
const record = (mode, filter, stride, count, enc, want) => {
	const h = Buffer.alloc(12);
	h[0] = mode;
	h[1] = filter;
	h.writeUInt16LE(stride, 2);
	h.writeUInt32LE(count, 4);
	h.writeUInt32LE(enc.length, 8);
	for (const part of [h, enc, want]) fs.writeSync(out, part);
};

if (encoderPath) {
	const encoder = await load(encoderPath, 'MeshoptEncoder');
	const modes = [0, 0, 0, 0];
	let seed = 7;
	const rand = () => {
		seed ^= seed << 13;
		seed ^= seed >>> 17;
		seed ^= seed << 5;
		return seed >>> 0;
	};
	const vertex = (count, stride, kind) => {
		const d = new Uint8Array(count * stride);
		for (let i = 0; i < d.length; i++) {
			const k = i % stride, e = (i / stride) | 0;
			d[i] = kind === 0 ? rand() : kind === 1 ? (e >> (k % 5)) + k : kind === 2 ? (rand() % 29 ? 0 : rand()) : (e * 3 + (rand() % (k % 2 ? 4 : 16))) >> (k % 3);
		}
		return d;
	};
	// 16-bit ramps and slowly changing floats: what codec v1's two other delta modes are for
	const wide = (count, stride, floats) => {
		const d = new Uint8Array(count * stride);
		const view = new DataView(d.buffer);
		for (let e = 0; e < count; e++) {
			for (let k = 0; k < stride; k += floats ? 4 : 2) {
				if (floats) view.setFloat32(e * stride + k, 1 + e * 0.001 * (k + 1) + (rand() % 4) * 1e-6, true);
				else view.setUint16(e * stride + k, e * (200 + k) + (rand() % 16), true);
			}
		}
		return d;
	};
	for (const stride of [4, 8, 12, 16, 32, 100, 256]) {
		for (const count of [0, 1, 17, 255, 256, 257, 1001, 9000]) {
			const kind = (count + stride / 4) % 6;
			const data = kind < 4 ? vertex(count, stride, kind) : wide(count, stride, kind === 5);
			record(0, 0, stride, count, encoder.encodeVertexBuffer(data, count, stride), data);
			// codec v1 exists in newer encoders only
			for (let level = 0; encoder.encodeVertexBufferLevel && level < 4; level++) {
				const enc = encoder.encodeVertexBufferLevel(data, count, stride, level, 1);
				for (const m of enc.subarray(enc.length - stride / 4)) modes[m & 3]++;
				record(0, 0, stride, count, enc, data);
			}
		}
	}
	if (encoder.encodeVertexBufferLevel) console.log(`codec v1 channels by delta mode: ${modes}`);
	for (let round = 0; round < 40; round++) {
		const count = 3 * (1 + (rand() % 700));
		const range = [8, 40, 2000, 100000][round % 4];
		const idx = new Uint32Array(count);
		// every other round is strip-like, to reach the edge and vertex caches
		for (let i = 0; i < count; i++) idx[i] = round % 8 < 4 ? rand() % range : (((i / 3) | 0) + (rand() % 4)) % range;
		const bytes = new Uint8Array(idx.buffer);
		for (const stride of range > 65535 ? [4] : [2, 4]) {
			const src = stride === 2 ? new Uint8Array(Uint16Array.from(idx).buffer) : bytes;
			const tri = encoder.encodeIndexBuffer(src, count, stride);
			record(1, 0, stride, count, tri, decode(tri, count, stride, 1, 0));
			record(2, 0, stride, count, encoder.encodeIndexSequence(src, count, stride), src);
		}
	}
	for (const count of [1, 100, 5000]) {
		const f = new Float32Array(count * 4);
		for (let i = 0; i < count; i++) {
			const v = [0, 1, 2, 3].map(() => (rand() % 2001) / 1000 - 1);
			const l = Math.hypot(...v) || 1;
			f.set(v.map((x) => x / l), i * 4);
		}
		const filtered = [];
		for (const bits of [2, 5, 8]) filtered.push([1, 4, encoder.encodeFilterOct(f, count, 4, bits)]);
		for (const bits of [9, 12, 16]) filtered.push([1, 8, encoder.encodeFilterOct(f, count, 8, bits)]);
		for (const bits of [4, 12, 16]) filtered.push([2, 8, encoder.encodeFilterQuat(f, count, 8, bits)]);
		for (const bits of [1, 15, 24]) filtered.push([3, 16, encoder.encodeFilterExp(f, count, 16, bits)]);
		for (const [filter, stride, data] of filtered) {
			const enc = encoder.encodeVertexBuffer(data, count, stride);
			record(0, filter, stride, count, enc, decode(enc, count, stride, 0, filter));
		}
	}
}

if (glbDir) {
	let files = 0;
	for (const name of fs.readdirSync(glbDir, { recursive: true }).sort()) {
		if (!name.endsWith('.glb')) continue;
		const b = fs.readFileSync(path.join(glbDir, name));
		if (b.length < 20 || b.readUInt32LE(0) !== 0x46546c67) continue;
		const jsonLength = b.readUInt32LE(12);
		const json = JSON.parse(b.subarray(20, 20 + jsonLength).toString());
		const bin = b.subarray(20 + jsonLength + 8);
		files++;
		for (const v of json.bufferViews ?? []) {
			const x = v.extensions?.EXT_meshopt_compression ?? v.extensions?.KHR_meshopt_compression;
			if (!x) continue;
			const mode = MODES.indexOf(x.mode), filter = FILTERS.indexOf(x.filter ?? 'NONE');
			const enc = bin.subarray(x.byteOffset ?? 0, (x.byteOffset ?? 0) + x.byteLength);
			record(mode, filter, x.byteStride, x.count, enc, decode(enc, x.count, x.byteStride, mode, filter));
		}
	}
	console.log(`${files} glb files`);
}
fs.closeSync(out);
