const API = "https://www.googleapis.com/drive/v3/files";
const KEY = import.meta.env.VITE_DRIVE_API_KEY;

export function parseFolderLink(link) {
  const match = link.match(/\/folders\/([\w-]+)/) || link.match(/[?&]id=([\w-]+)/);
  if (!match) throw new Error("That is not a Drive folder link. It should contain /folders/.");
  const resourceKey = link.match(/[?&]resourcekey=([\w-]+)/)?.[1];
  return { id: match[1], resourceKey };
}

async function call(url, id, resourceKey) {
  const headers = resourceKey ? { "X-Goog-Drive-Resource-Keys": `${id}/${resourceKey}` } : {};
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message || `Drive returned error ${res.status}`);
  }
  return res;
}

// Lists every image in the folder, including subfolders
export async function listPhotos({ id, resourceKey }, onProgress) {
  const folders = [{ id, resourceKey }];
  const photos = [];
  while (folders.length) {
    const folder = folders.shift();
    let pageToken = "";
    do {
      const params = new URLSearchParams({
        key: KEY,
        q: `'${folder.id}' in parents and trashed = false`,
        fields: "nextPageToken, files(id,name,mimeType,resourceKey,thumbnailLink,imageMediaMetadata(time))",
        pageSize: "1000",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        pageToken,
      });
      const data = await (await call(`${API}?${params}`, folder.id, folder.resourceKey)).json();
      for (const file of data.files) {
        if (file.mimeType === "application/vnd.google-apps.folder") folders.push(file);
        else if (file.mimeType.startsWith("image/")) photos.push(file);
      }
      onProgress(photos.length);
      pageToken = data.nextPageToken || "";
    } while (pageToken);
  }
  return photos;
}

export async function downloadPhoto(photo) {
  const url = `${API}/${photo.id}?alt=media&key=${KEY}&supportsAllDrives=true`;
  const blob = await (await call(url, photo.id, photo.resourceKey)).blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = photo.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
