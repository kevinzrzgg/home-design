"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Dropzone, Field, PrimaryAction, ToolFrame } from "../Layout";

export const STYLES = ["Modern", "Minimalist", "Scandinavian", "Japandi", "Industrial", "Bohemian", "Coastal", "Classic"] as const;
type Style = (typeof STYLES)[number];

// On-device grade per style: [temperature tint, saturation, contrast, lift]
const GRADES: Record<Style, [number, number, number, number]> = {
  Modern: [0.05, 1.1, 1.12, 0.02], Minimalist: [0.02, 0.75, 1.05, 0.08], Scandinavian: [-0.08, 0.85, 1.0, 0.14],
  Japandi: [0.1, 0.8, 1.05, 0.06], Industrial: [0.12, 0.6, 1.25, -0.02], Bohemian: [0.18, 1.35, 1.08, 0.0],
  Coastal: [-0.15, 1.15, 1.0, 0.1], Classic: [0.08, 0.95, 1.1, 0.03],
};
const MAX_BYTES = 15 * 1024 * 1024;

export function RoomRestyle() {
  const [file, setFile] = useState<File | null>(null);
  const [style, setStyle] = useState<Style>("Scandinavian");
  const [state, setState] = useState<"idle" | "working" | "success" | "error">("idle");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [urls, setUrls] = useState<{ before: string; after: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const accept = (f: File | undefined) => {
    setUrls(null); setState("idle"); setError(""); setMessage("");
    if (!f) return;
    if (!f.type.startsWith("image/")) { setFile(null); setError("not an image"); setState("error"); setMessage("That file is not an image. Choose a JPG, PNG or WebP photo of your room."); return; }
    if (f.size > MAX_BYTES) { setFile(null); setError("too_large"); setState("error"); setMessage("That photo is over 15 MB. Choose a smaller one."); return; }
    setFile(f);
  };

  const run = async () => {
    if (!file) return;
    setState("working"); setMessage("");
    const img = new Image();
    const beforeUrl = URL.createObjectURL(file);
    try {
      img.src = beforeUrl;
      await img.decode();
    } catch { URL.revokeObjectURL(beforeUrl); setFile(null); setError("unsupported_format"); setState("error"); setMessage("That file is not an image this browser can open."); return; }
    const scale = Math.min(1, 768 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const draw = (grade?: [number, number, number, number]) => {
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const x = c.getContext("2d")!;
      x.drawImage(img, 0, 0, w, h);
      if (grade) {
        const [tint, sat, con, lift] = grade;
        const d = x.getImageData(0, 0, w, h), p = d.data;
        for (let i = 0; i < p.length; i += 4) {
          let r = p[i], g = p[i + 1], b = p[i + 2];
          const l = 0.299 * r + 0.587 * g + 0.114 * b;
          r = l + (r - l) * sat + tint * 40; g = l + (g - l) * sat; b = l + (b - l) * sat - tint * 40;
          r = (r - 128) * con + 128 + lift * 255; g = (g - 128) * con + 128 + lift * 255; b = (b - 128) * con + 128 + lift * 255;
          p[i] = Math.max(0, Math.min(255, r)); p[i + 1] = Math.max(0, Math.min(255, g)); p[i + 2] = Math.max(0, Math.min(255, b));
        }
        x.putImageData(d, 0, 0);
      }
      return new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
    };
    const [before, after] = await Promise.all([draw(), draw(GRADES[style])]);
    if (!before || !after) { setState("error"); setError("provider_error"); setMessage("The picture could not be made. Try another photo."); return; }
    setUrls({ before: URL.createObjectURL(before), after: URL.createObjectURL(after) });
    setState("success");
  };

  const download = () => {
    if (!urls) return;
    const pair = document.createElement("canvas");
    const a = new Image(), b = new Image();
    Promise.all([new Promise<void>((r) => { a.onload = () => r(); a.src = urls.before; }), new Promise<void>((r) => { b.onload = () => r(); b.src = urls.after; })]).then(() => {
      pair.width = a.width + b.width; pair.height = Math.max(a.height, b.height);
      const x = pair.getContext("2d")!; x.drawImage(a, 0, 0); x.drawImage(b, a.width, 0);
      pair.toBlob((blob) => { if (!blob) return; const u = URL.createObjectURL(blob); const l = document.createElement("a"); l.href = u; l.download = `${file?.name.replace(/\.\w+$/, "") ?? "room"}-${style.toLowerCase()}-before-after.png`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }, "image/png");
    });
  };

  const onDrop = (e: DragEvent) => { e.preventDefault(); accept(e.dataTransfer.files?.[0]); };
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const el = e.target;
    accept(el.files?.[0]);
    // Clear on the next tick so re-choosing the same file still fires change,
    // without emptying the selection during the change event itself.
    setTimeout(() => { el.value = ""; }, 0);
  };

  return (
    <div data-capability="room-restyle" data-operation="room-restyle" data-state={state}>
      <ToolFrame id="room-restyle" label="Room restyle" state={state} error={state === "error" ? error : undefined}
      input={
        <div className="ss-stack" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
          <Dropzone over={false} file={<input ref={input} id="hdFile" data-tool-input="hdfile" type="file" accept="image/*" onChange={onChange} />} choose="Choose a photo">
            <p>Drop a photo of your room here, or choose one from your device. JPG, PNG or WebP, up to 15 MB. It never leaves your device.</p>
          </Dropzone>
          {file ? <p role="status" aria-live="polite">Chosen: {file.name}</p> : null}
          <Field label="Design style" htmlFor="hdStyle">
            <select id="hdStyle" data-tool-input="hdstyle" value={style} onChange={(e) => setStyle(e.target.value as Style)}>
              {STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <PrimaryAction type="button" onClick={run} data-tool-action="primary" aria-disabled={!file || state === "working"}>Restyle my room</PrimaryAction>
          {message ? <p role="status" aria-live="polite">{message}</p> : null}
        </div>
      }
      result={
        <div data-tool-output data-state={state === "success" ? "done" : state === "working" ? "working" : "empty"} aria-live="polite">
          {state === "working" ? <p>Restyling your room in {style} on this device…</p> : null}
          {urls ? (
            <div className="ss-stack">
              <p>{style} · made on your device, no watermark</p>
              <div className="ss-cluster">
                <figure><img src={urls.before} alt="Your room before" width={768} /> <figcaption>Before</figcaption></figure>
                <figure><img src={urls.after} alt={`Your room restyled in ${style}`} width={768} /> <figcaption>{style}</figcaption></figure>
              </div>
              <PrimaryAction type="button" onClick={download} data-shipsite-export="png">Download before-and-after (no watermark)</PrimaryAction>
            </div>
          ) : !state === false && state !== "working" ? <p data-state="empty">Your before and after appear here.</p> : null}
        </div>
      }
      />
    </div>
  );
}
