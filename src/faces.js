import * as faceapi from "@vladmandic/face-api";
import { getImage, store } from "./dedupe";

const MODELS = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model";
let ready;

function loadModels() {
  ready ??= Promise.all([
    faceapi.nets.ssdMobilenetv1.loadFromUri(MODELS),
    faceapi.nets.faceLandmark68Net.loadFromUri(MODELS),
    faceapi.nets.faceRecognitionNet.loadFromUri(MODELS),
  ]).catch((err) => { ready = undefined; throw err; });
  return ready;
}

async function detect(bitmap) {
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  return faceapi
    .detectAllFaces(canvas, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.4 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
}

// The largest face in the selfie or uploaded photo
export async function readReference(blob) {
  await loadModels();
  const image = await createImageBitmap(blob);
  const faces = await detect(image);
  image.close();
  if (!faces.length) throw new Error("No face found. Use a clear, front-facing photo.");
  faces.sort((a, b) => b.detection.box.area - a.detection.box.area);
  return faces[0].descriptor;
}

export async function scanFaces(photos, onProgress) {
  await loadModels();
  const found = {};
  let next = 0, done = 0, failed = 0;
  async function worker() {
    while (next < photos.length) {
      const photo = photos[next++];
      let faces = await store("readonly", (s) => s.get(`faces:${photo.id}`));
      if (!faces) {
        try {
          const { image } = await getImage(photo, 1600);
          faces = (await detect(image)).map((f) => f.descriptor);
          image.close();
          await store("readwrite", (s) => s.put(faces, `faces:${photo.id}`));
        } catch {
          failed++;
          faces = [];
        }
      }
      found[photo.id] = faces;
      onProgress(++done);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return { found, failed };
}

export const isMatch = (faces = [], reference, limit) =>
  faces.some((face) => faceapi.euclideanDistance(face, reference) <= limit);