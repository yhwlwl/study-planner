import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = process.argv[2];
if (!root) throw new Error('Usage: node backup-storage.mjs PRIVATE_BASELINE_DIRECTORY');
const catalog = { storage: JSON.parse(fs.readFileSync(path.join(root, 'storage-catalog.private.json'))).objects };
const source = JSON.parse(fs.readFileSync(path.join(root, 'environment.private.json')));
const env = source.environment || source;
const output = path.join(root, 'storage');
fs.mkdirSync(output, { recursive: true, mode: 0o700 });
const journal = path.join(output, 'manifest.jsonl');
const prior = new Map(fs.existsSync(journal) ? fs.readFileSync(journal, 'utf8').trim().split('\n').filter(Boolean).map(x => { const r = JSON.parse(x); return [r.id, r]; }) : []);
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
let next = 0, done = 0, bytes = 0;
const errors = [];
async function worker() {
  while (next < catalog.storage.length) {
    const object = catalog.storage[next++];
    if (!/^[a-zA-Z0-9-]+$/.test(object.id)) throw new Error('Unsafe object ID');
    const file = path.join(output, object.id.slice(0, 2), object.id);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    try {
      let record = prior.get(object.id);
      if (!record || record.updated_at !== object.updated_at || !fs.existsSync(file) || sha(fs.readFileSync(file)) !== record.sha256) {
        let data;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const key = object.name.split('/').map(encodeURIComponent).join('/');
            const response = await fetch(`${env.SUPABASE_URL}/storage/v1/object/authenticated/${encodeURIComponent(object.bucket_id)}/${key}`, {
              headers: { Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, apikey: env.SUPABASE_SERVICE_ROLE_KEY },
              signal: AbortSignal.timeout(60000),
            });
            if (!response.ok) throw new Error(`storage_http_${response.status}`);
            data = Buffer.from(await response.arrayBuffer());
            const expected = Number(object.metadata?.size);
            if (Number.isFinite(expected) && data.length !== expected) throw new Error('object_size_mismatch');
            break;
          } catch (e) { if (attempt === 2) throw e; }
        }
        const temp = `${file}.${process.pid}.part`;
        fs.writeFileSync(temp, data, { mode: 0o600, flag: 'wx' });
        fs.renameSync(temp, file);
        record = { id: object.id, bucket: object.bucket_id, name: object.name, updated_at: object.updated_at, size: data.length, mime: object.metadata?.mimetype || 'application/octet-stream', sha256: sha(data), file: path.relative(output, file) };
        fs.appendFileSync(journal, JSON.stringify(record) + '\n', { mode: 0o600 });
      }
      bytes += record.size; done++;
      if (done % 50 === 0) console.log(JSON.stringify({ objects_verified: done, total: catalog.storage.length, bytes_verified: bytes }));
    } catch (e) { errors.push({ id: object.id, error: e.message }); }
  }
}
await Promise.all([worker(), worker()]);
const result = { completed_at: new Date().toISOString(), objects_verified: done, total: catalog.storage.length, bytes_verified: bytes, errors };
fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(result, null, 2), { mode: 0o600 });
console.log(JSON.stringify(result));
if (errors.length || done !== catalog.storage.length) process.exitCode = 1;
