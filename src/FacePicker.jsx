import { useEffect, useRef, useState } from "react";

export default function FacePicker({ disabled, onPick, onError }) {
  const video = useRef(null);
  const [stream, setStream] = useState(null);
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    if (stream) video.current.srcObject = stream;
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, [stream]);

  async function openCamera() {
    try {
      setStream(await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } }));
    } catch {
      onError("Could not open the camera. Allow camera access and try again.");
    }
  }

  function capture() {
    if (!video.current.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.current.videoWidth;
    canvas.height = video.current.videoHeight;
    canvas.getContext("2d").drawImage(video.current, 0, 0);
    setStream(null);
    canvas.toBlob(onPick, "image/jpeg");
  }

  return (
    <section className="picker">
      {stream ? (
        <>
          <video ref={video} autoPlay playsInline muted />
          <button onClick={capture}>Capture</button>
          <button onClick={() => setStream(null)}>Cancel</button>
        </>
      ) : (
        <>
          <button disabled={disabled} onClick={openCamera}>Find me (live selfie)</button>
          <label><input type="checkbox" checked={allowed} onChange={(e) => setAllowed(e.target.checked)} /> This is me, or I have their permission</label>
          <label>Upload a photo: <input type="file" accept="image/*" disabled={disabled || !allowed} onChange={(e) => { if (e.target.files[0]) onPick(e.target.files[0]); e.target.value = ""; }} /></label>
        </>
      )}
    </section>
  );
}