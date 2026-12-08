const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const dec = new TextDecoder("utf-8", { fatal: true });

function readHeaders(buffer, expected) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const pending = new Map(expected.map(entry => [entry.path, entry]));
  const files = [];
  let offset = 0;
  while (offset + 30 <= bytes.length && view.getUint32(offset, true) === LOCAL_HEADER) {
    const flags = view.getUint16(offset+6, true);
    const method = view.getUint16(offset+8, true);
    const compressed = view.getUint32(offset+18, true);
    const size = view.getUint32(offset+22, true);
    const nameEnd = offset+30+view.getUint16(offset+26, true);
    const dataStart = nameEnd+view.getUint16(offset+28, true);
    const dataEnd = dataStart+compressed;
    if ((flags & ~0x800) || ![0,8].includes(method) || dataEnd > bytes.length) {
      throw new Error("Формат ZIP не совпадает с медиапаком «Войны».");
    }
    const path = dec.decode(bytes.subarray(offset+30, nameEnd));
    const entry = pending.get(path);
    if (!entry || entry.size !== size) throw new Error(`Лишний, повторный или изменённый файл: ${path}.`);
    pending.delete(path);
    files.push({ ...entry, method, compressed: bytes.subarray(dataStart,dataEnd) });
    offset = dataEnd;
  }
  if (pending.size || offset+4 > bytes.length || view.getUint32(offset,true) !== CENTRAL_HEADER) {
    throw new Error("Медиапак неполный. Выбери исходный ZIP «Война - медиа для сервера».");
  }
  return files;
}

function crc32(bytes) {
  let checksum = 0xffffffff;
  for (const byte of bytes) {
    checksum ^= byte;
    for (let bit=0; bit<8; bit++) checksum = (checksum >>> 1) ^ (0xedb88320 & -(checksum & 1));
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

async function unpack(entry) {
  const { compressed, method, path, size } = entry;
  let data = compressed;
  if (method === 8) {
    data = new Uint8Array(size);
    const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    let offset = 0;
    try {
      for (;;) {
        const { done,value } = await reader.read();
        if (done) break;
        if (offset+value.length > size) {
          await reader.cancel();
          throw new Error(`После распаковки файл больше ожидаемого: ${path}.`);
        }
        data.set(value,offset);
        offset += value.length;
      }
    } finally {
      reader.releaseLock();
    }
    if (offset !== size) throw new Error(`Архив повреждён: ${path}.`);
  } else if (data.byteLength !== size) {
    throw new Error(`Размер файла не совпал: ${path}.`);
  }
  if (globalThis.crypto?.subtle) {
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
    const hex = [...hash].map(byte => byte.toString(16).padStart(2,"0")).join("");
    if (hex !== entry.sha256) throw new Error(`Содержимое файла изменилось: ${path}.`);
  } else if (crc32(data) !== entry.crc32) {
    throw new Error(`Проверка целостности не пройдена: ${path}.`);
  }
  const name = path.split("/").at(-1);
  return new File([data],name,{ type: name.endsWith(".mp3") ? "audio/mpeg" : "image/webp" });
}

export async function installMedia(zip, expected, picker) {
  const size = expected.reduce((total,file) => total+file.size,0);
  if (zip.size > size+1024*1024) throw new Error("Архив больше ожидаемого медиапака.");
  const entries = readHeaders(await zip.arrayBuffer(),expected);
  const files = [];
  for (const entry of entries) files.push({ path:entry.path, file:await unpack(entry) });

  const source = "data";
  const cache = new Map();
  const basename = name => decodeURIComponent(String(name).replace(/[/\\]+$/g,"").split(/[/\\]/).at(-1));
  async function list(path) {
    if (!cache.has(path)) cache.set(path,await picker.browse(source,path));
    return cache.get(path);
  }
  const checked = new Set([""]);
  let uploaded = 0, skipped = 0;
  for (const { path,file } of files) {
    const parts = path.split("/");
    parts.pop();
    let parent = "";
    for (const part of parts) {
      const dir = parent ? `${parent}/${part}` : part;
      if (!checked.has(dir)) {
        const listing = await list(parent);
        if (!listing.dirs.some(entry => basename(entry) === part)) {
          const made = await picker.createDirectory(source,dir);
          if (made?.error) throw new Error(made.error);
          cache.delete(parent);
        }
        checked.add(dir);
      }
      parent = dir;
    }
    const directory = await list(parent);
    if (directory.files.some(entry => basename(entry) === file.name)) {
      skipped++;
      continue;
    }
    const result = await picker.upload(source,parent,file,{}, { notify:false });
    if (!result?.path || result.error) throw new Error(result?.error || `Сервер не принял файл ${file.name}.`);
    uploaded++;
  }
  return { uploaded,skipped };
}
