import { useMemo, useState } from "react";
import { parseFolderLink, listPhotos, downloadPhoto } from "./drive";
import { analysePhotos, groupShots } from "./dedupe";
import { readReference, scanFaces, isMatch } from "./faces";
import FacePicker from "./FacePicker";

export default function App() {
  const [link, setLink] = useState("");
  const [photos, setPhotos] = useState([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState(null);
  const [limit, setLimit] = useState(0.4);
  const [person, setPerson] = useState(null);
  const [faceLimit, setFaceLimit] = useState(0.5);
  const matched = useMemo(
    () => (person ? photos.filter((p) => isMatch(person.found[p.id], person.face, faceLimit)) : photos),
    [person, photos, faceLimit]);
  const best = useMemo(() => {
    if (!items) return null;
    const ids = new Set(matched.map((p) => p.id));
    return groupShots(items.filter((i) => ids.has(i.photo.id)), limit);
  }, [items, matched, limit]);
  const shown = best ?? matched;

  async function load(e) {
    e.preventDefault();
    setBusy(true);
    setPhotos([]);
    setItems(null);
    setPerson(null);
    setStatus("Reading the folder…");
    try {
      const found = await listPhotos(parseFolderLink(link), (n) => setStatus(`Found ${n} photos…`));
      setPhotos(found);
      setStatus(found.length ? `${found.length} photos. Click one to download it.` : "No photos found. Check that the folder is shared with anyone with the link.");
    } catch (err) {
      setStatus(err.message);
    }
    setBusy(false);
  }

  async function toggleBest() {
    if (items) {
      setItems(null);
      setStatus(`Showing all ${photos.length} photos.`);
      return;
    }
    setBusy(true);
    try {
      const result = await analysePhotos(photos, (n, full, failed) =>
        setStatus(`Checking ${n} of ${photos.length}… (${full} full downloads, ${failed} unreadable)`));
      setItems(result.items);
      setStatus(result.failed ? `${result.failed} photos could not be read and were kept. Try again in a few minutes.` : "Done.");
    } catch (err) {
      setStatus(err.message);
    }
    setBusy(false);
  }

  async function findPerson(blob) {
    setBusy(true);
    try {
      setStatus("Loading face models…");
      const face = await readReference(blob);
      const { found, failed } = await scanFaces(photos, (n) => setStatus(`Looking for faces: ${n} of ${photos.length}…`));
      setPerson({ face, found });
      setStatus(failed ? `Done. ${failed} photos could not be checked.` : "Done.");
    } catch (err) {
      setStatus(err.message);
    }
    setBusy(false);
  }

  async function download(photo) {
    setStatus(`Downloading ${photo.name}…`);
    try {
      await downloadPhoto(photo);
      setStatus(`Downloaded ${photo.name}.`);
    } catch (err) {
      setStatus(`Download failed: ${err.message}`);
    }
  }

  return (
    <main>
      <h1>Event Photos</h1>
      <form onSubmit={load}>
        <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste a Drive folder link" aria-label="Drive folder link" required />
        <button disabled={busy}>Show photos</button>
      </form>
      <p role="status">{status}</p>
      {photos.length > 0 && <FacePicker disabled={busy} onPick={findPerson} onError={setStatus} />}
      {person && (
        <div className="slider">
          {matched.length} photos of this person. Show more matches →
          <input type="range" min="0.35" max="0.65" step="0.01" value={faceLimit} onChange={(e) => setFaceLimit(Number(e.target.value))} />
          <button onClick={() => setPerson(null)}>Show everyone</button>
        </div>
      )}
      {photos.length > 0 && (
        <button className="toggle" onClick={toggleBest} disabled={busy}>
          {best ? "Show all shots" : "Show best shots only"}
        </button>
      )}
      {best && (
        <label className="slider">
          {best.length} best shots from {matched.length}. Merge more →
          <input type="range" min="0.2" max="0.65" step="0.05" value={limit} onChange={(e) => setLimit(Number(e.target.value))} />
        </label>
      )}
      <div className="grid">
        {shown.map((p) => (
          <button key={p.id} className="photo" onClick={() => download(p)} title={`Download ${p.name}`}>
            <img src={p.thumbnailLink} alt={p.name} loading="lazy" referrerPolicy="no-referrer" />
            {p.similar > 0 && <span>+{p.similar} similar</span>}
          </button>
        ))}
      </div>
      <button className="toggle" onClick={() => { indexedDB.deleteDatabase("event-photos"); location.reload(); }}>Clear saved data</button>
    </main>
  );
}