const KEY = import.meta.env.VITE_DRIVE_API_KEY;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Small thumbnail first (fast). Full file only if the thumbnail keeps failing (slow).
export async function getImage(photo, size = 600) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(photo.thumbnailLink.replace(/=s\d+$/, `=s${size}`), { referrerPolicy: "no-referrer" });
      if (res.ok) return { image: await createImageBitmap(await res.blob()), full: false };
      if (res.status !== 429) break;
    } catch {
      break;
    }
    await sleep(1000 * (attempt + 1));
  }
  const headers = photo.resourceKey ? { "X-Goog-Drive-Resource-Keys": `${photo.id}/${photo.resourceKey}` } : {};
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${photo.id}?alt=media&key=${KEY}`, { headers });
  if (!res.ok) throw new Error(`Could not read ${photo.name}`);
  return { image: await createImageBitmap(await res.blob()), full: true };
}

// Results are saved in the browser, so a second run on the same folder is quick
const database = new Promise((resolve) => {
  const open = indexedDB.open("event-photos", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("shots");
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => resolve(null);
});

export async function store(mode, action) {
  const db = await database;
  if (!db) return undefined;
  return new Promise((resolve) => {
    const request = action(db.transaction("shots", mode).objectStore("shots"));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(undefined);
  });
}

function grayscale(image, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  return Array.from({ length: width * height }, (_, i) =>
    0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
}

const N = 32;

function analyse(image) {
  const pixels = Float32Array.from(grayscale(image, N, N));

  // Sharpness: variance of the Laplacian
  const w = 400;
  const h = Math.max(3, Math.round((image.height / image.width) * w));
  const g = grayscale(image, w, h);
  let sum = 0, squares = 0, light = 0, n = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const edge = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      sum += edge;
      squares += edge * edge;
      light += g[i];
      n++;
    }
  const sharpness = squares / n - (sum / n) ** 2;
  // Penalise very dark or washed-out shots
  const exposure = 1 - Math.abs(light / n - 128) / 256;
  return { pixels, score: sharpness * exposure };
}

const takenAt = (photo) => {
  const time = photo.imageMediaMetadata?.time;
  return time ? Date.parse(time.replace(/^(\d+):(\d+):(\d+) /, "$1-$2-$3T")) : null;
};

// Difference between two photos, allowing a little camera movement. 0 = identical.
function difference(a, b) {
  let best = Infinity;
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      let n = 0, sa = 0, sb = 0, qa = 0, qb = 0;
      const pairs = [];
      for (let y = Math.max(0, dy); y < N + Math.min(0, dy); y++)
        for (let x = Math.max(0, dx); x < N + Math.min(0, dx); x++) {
          const p = a[y * N + x], q = b[(y - dy) * N + x - dx];
          pairs.push(p, q);
          sa += p; sb += q; qa += p * p; qb += q * q; n++;
        }
      const ma = sa / n, mb = sb / n;
      const da = Math.sqrt(Math.max(0, qa / n - ma * ma)) + 1;
      const db = Math.sqrt(Math.max(0, qb / n - mb * mb)) + 1;
      let total = 0;
      for (let i = 0; i < pairs.length; i += 2) total += Math.abs((pairs[i] - ma) / da - (pairs[i + 1] - mb) / db);
      best = Math.min(best, total / n);
    }
  return best;
}

export async function analysePhotos(photos, onProgress) {
  const items = [];
  let next = 0, done = 0, failed = 0, full = 0;
  async function worker() {
    while (next < photos.length) {
      const photo = photos[next++];
      let data = await store("readonly", (s) => s.get(photo.id));
      if (!data) {
        try {
          const source = await getImage(photo);
          if (source.full) full++;
          data = analyse(source.image);
          source.image.close();
          await store("readwrite", (s) => s.put(data, photo.id));
        } catch {
          failed++;
          data = { pixels: null, score: 0 };
        }
      }
      items.push({ photo, time: takenAt(photo), ...data });
      onProgress(++done, full, failed);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  items.sort((a, b) => (a.time ?? 0) - (b.time ?? 0) || a.photo.name.localeCompare(b.photo.name, undefined, { numeric: true }));
  return { items, failed };
}

// Instant: can be re-run whenever the slider moves
export function groupShots(items, limit) {
  const groups = [];
  for (const item of items) {
    let match = null, closest = Infinity;
    if (item.pixels)
      for (const group of groups.slice(-30)) {
        for (const other of new Set([group[0], group[group.length - 1]])) {
          if (!other.pixels) continue;
          const near = item.time && other.time && Math.abs(item.time - other.time) <= 60000;
          const d = difference(item.pixels, other.pixels);
          if (d <= limit + (near ? 0.15 : 0) && d < closest) {
            match = group;
            closest = d;
          }
        }
      }
    if (match) match.push(item);
    else groups.push([item]);
  }
  return groups.map((group) => ({
    ...group.reduce((a, b) => (b.score > a.score ? b : a)).photo,
    similar: group.length - 1,
  }));
}