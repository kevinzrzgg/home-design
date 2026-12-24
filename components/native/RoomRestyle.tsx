"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type DragEvent as ReactDragEvent, type ChangeEvent as ReactChangeEvent, type ReactNode } from "react";
import { Dropzone, PrimaryAction, ToolFrame } from "../Layout";
import { formatMessage, type UiStrings } from "../../lib/ui-strings";

import { OfferCard, type PaywallOffer } from "../Paywall";
import { track } from "../../lib/shipsite-events";

// Entry offer for the tool's result moment — numbers from the pricing
// contract (pricing.md): the one-off credit pack is the cheapest paid way in.
const HD_OFFER: PaywallOffer = {
  id: "hd-pack",
  tierId: "pack",
  button: "Get the credit pack — launches soon",
  terms: "Paid cloud renders are not open yet — cloud images start only when cloud renders launch.",
  href: "/api/pay/checkout?plan=pack",
  // Checkout is closed while the paid cloud renders are: the button reveals
  // this notice inline instead of navigating into a failing checkout.
  notice: "The credit pack is not purchasable yet — it opens when cloud renders launch.",
  noticeHref: "/contact/",
  noticeLinkLabel: "Join the waitlist",
};

const STYLES = ["warm-modern", "minimalist", "scandinavian", "industrial"] as const;
type StyleId = (typeof STYLES)[number];
const CHIP: Record<StyleId, string> = { "warm-modern": "warm", minimalist: "min", scandinavian: "scan", industrial: "ind" };

/** One style's look, as the render pipeline applies it: channel gains, contrast, brightness, saturation and a warm (sepia) mix. */
type Grade = { gain: [number, number, number]; contrast: number; brightness: number; sat: number; warm: number };

const GRADES: Record<StyleId, Grade> = {
  "warm-modern": { gain: [1.07, 1.0, 0.9], contrast: 1.08, brightness: 0.98, sat: 1.16, warm: 0.2 },
  minimalist: { gain: [1.0, 1.01, 1.04], contrast: 1.03, brightness: 1.06, sat: 0.8, warm: 0.05 },
  scandinavian: { gain: [1.03, 1.0, 1.06], contrast: 0.99, brightness: 1.09, sat: 0.94, warm: 0.03 },
  industrial: { gain: [0.95, 0.99, 1.08], contrast: 1.22, brightness: 0.92, sat: 0.68, warm: 0.12 },
};

const MAX_WIDTH = 1180;
const MAX_BYTES = 80 * 1024 * 1024;
const ACCEPT = "image/png,image/jpeg,image/webp";

type ToolState = "idle" | "ready" | "working" | "success" | "error";
type ErrorCode = "unsupported_format" | "decode_failed" | "too_large";

function styleName(t: UiStrings, id: StyleId): string {
  return id === "warm-modern" ? t.styleWarmModern : id === "minimalist" ? t.styleMinimalist : id === "scandinavian" ? t.styleScandinavian : t.styleIndustrial;
}

/** The style's grade, applied in place to a block of pixels (the whole image is done in chunks so the bar moves). */
function gradeInPlace(data: ImageData, g: Grade) {
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] / 255, gr = d[i + 1] / 255, b = d[i + 2] / 255;
    const luma = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
    r = luma + (r - luma) * g.sat;
    gr = luma + (gr - luma) * g.sat;
    b = luma + (b - luma) * g.sat;
    r = ((r - 0.5) * g.contrast + 0.5) * g.brightness;
    gr = ((gr - 0.5) * g.contrast + 0.5) * g.brightness;
    b = ((b - 0.5) * g.contrast + 0.5) * g.brightness;
    r *= g.gain[0];
    gr *= g.gain[1];
    b *= g.gain[2];
    if (g.warm > 0) {
      const sr = 0.393 * r + 0.769 * gr + 0.189 * b;
      const sg = 0.349 * r + 0.686 * gr + 0.168 * b;
      const sb = 0.272 * r + 0.534 * gr + 0.131 * b;
      r += (sr - r) * g.warm;
      gr += (sg - gr) * g.warm;
      b += (sb - b) * g.warm;
    }
    d[i] = r <= 0 ? 0 : r >= 1 ? 255 : Math.round(r * 255);
    d[i + 1] = gr <= 0 ? 0 : gr >= 1 ? 255 : Math.round(gr * 255);
    d[i + 2] = b <= 0 ? 0 : b >= 1 ? 255 : Math.round(b * 255);
    d[i + 3] = 255;
  }
}

function drawTo(target: HTMLCanvasElement, src: HTMLCanvasElement) {
  target.width = src.width;
  target.height = src.height;
  target.getContext("2d")?.drawImage(src, 0, 0);
}

function clampSeam(pct: number): number {
  return Math.min(82, Math.max(18, pct));
}

const SEAM_KEYS: Record<string, number> = { ArrowLeft: -4, ArrowRight: 4, ArrowDown: -4, ArrowUp: 4 };

/** The room restyler: a photo in, a restyled render of the same room beside it, a draggable seam between the two. */
export default function RoomRestyle({ t }: { t: UiStrings }) {
  const [state, setState] = useState<ToolState>("idle");
  const [errCode, setErrCode] = useState<ErrorCode>("unsupported_format");
  const [style, setStyle] = useState<StyleId>("scandinavian");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [over, setOver] = useState(false);
  const [seam, setSeam] = useState(50);
  const [meta, setMeta] = useState("");

  const srcRef = useRef<HTMLCanvasElement | null>(null);
  const outRef = useRef<HTMLCanvasElement | null>(null);
  const beforeRef = useRef<HTMLCanvasElement | null>(null);
  const afterRef = useRef<HTMLCanvasElement | null>(null);
  const compareRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const fileUrl = useRef<string | null>(null);

  useEffect(() => () => { if (fileUrl.current) URL.revokeObjectURL(fileUrl.current); }, []);

  const fail = useCallback((code: ErrorCode) => {
    setErrCode(code);
    setState("error");
  }, []);

  const drawSource = useCallback((source: ImageBitmap | HTMLImageElement) => {
    const w = Math.min(MAX_WIDTH, source.width);
    const h = Math.max(1, Math.round((source.height / source.width) * w));
    const canvas = srcRef.current ?? document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")?.drawImage(source as CanvasImageSource, 0, 0, w, h);
    srcRef.current = canvas;
  }, []);

  const pick = useCallback(async (picked: File | undefined) => {
    if (!picked) return;
    if (picked.size > MAX_BYTES) return fail("too_large");
    const kind = /^image\/(png|jpeg|webp)$/.test(picked.type);
    if (!kind) return fail("unsupported_format");
    if (fileUrl.current) URL.revokeObjectURL(fileUrl.current);
    fileUrl.current = URL.createObjectURL(picked);
    setFile(picked);
    const kb = Math.max(1, Math.round(picked.size / 1024));
    setMeta(kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);
    let source: ImageBitmap | HTMLImageElement | null = null;
    try {
      source = await createImageBitmap(picked, { imageOrientation: "from-image" });
    } catch {
      try {
        source = await createImageBitmap(picked);
      } catch {
        source = null;
      }
    }
    if (!source) {
      try {
        const img = new Image();
        img.src = fileUrl.current;
        await img.decode();
        source = img;
      } catch {
        return fail("decode_failed");
      }
    }
    drawSource(source);
    setProgress(0);
    setState("ready");
  }, [drawSource, fail]);

  const run = useCallback(async () => {
    const src = srcRef.current;
    if (!src || state === "working" || state === "idle") return;
    setState("working");
    setProgress(0);
    try {
      const out = outRef.current ?? document.createElement("canvas");
      out.width = src.width;
      out.height = src.height;
      outRef.current = out;
      const sctx = src.getContext("2d", { willReadFrequently: true });
      const octx = out.getContext("2d");
      if (!sctx || !octx) throw new Error("canvas");
      const grade = GRADES[style];
      const rows = 32;
      for (let y = 0; y < src.height; y += rows) {
        const h = Math.min(rows, src.height - y);
        const block = sctx.getImageData(0, y, src.width, h);
        gradeInPlace(block, grade);
        octx.putImageData(block, 0, y);
        setProgress(Math.round(((y + h) / src.height) * 100));
        await new Promise((r) => setTimeout(r, 0));
      }
      setState("success");
    } catch {
      fail("decode_failed");
    }
  }, [fail, state, style]);

  useEffect(() => {
    if (state !== "success") return;
    if (beforeRef.current && srcRef.current) drawTo(beforeRef.current, srcRef.current);
    if (afterRef.current && outRef.current) drawTo(afterRef.current, outRef.current);
  }, [state]);

  const download = useCallback(async () => {
    const before = srcRef.current;
    const after = outRef.current;
    if (!before || !after) return;
    const gap = 28;
    const labelH = 64;
    const c = document.createElement("canvas");
    c.width = before.width * 2 + gap;
    c.height = before.height + labelH;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#f6f1e7";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(before, 0, 0);
    ctx.drawImage(after, before.width + gap, 0);
    ctx.fillStyle = "#22403a";
    ctx.font = "600 30px 'Albert Sans', system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(t.before, 16, before.height + labelH / 2);
    ctx.fillText(styleName(t, style), before.width + gap + 16, before.height + labelH / 2);
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, "image/png"));
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "room-before-after.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }, [style, t]);

  const onHandleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
  };
  const onHandleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current || !compareRef.current) return;
    const box = compareRef.current.getBoundingClientRect();
    if (!box.width) return;
    setSeam(clampSeam(((e.clientX - box.left) / box.width) * 100));
  };
  const onHandleUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    dragging.current = false;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
  };
  const onHandleKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = SEAM_KEYS[e.key];
    if (step === undefined) return;
    e.preventDefault();
    setSeam((s) => clampSeam(s + step));
  };

  const onDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    void pick(e.dataTransfer.files?.[0]);
  };
  const onChoose = (e: ReactChangeEvent<HTMLInputElement>) => {
    void pick(e.target.files?.[0]);
  };

  // The conversion plan puts the paywall at the wait: while the restyle runs,
  // the offer sits beside the progress and reports itself here (the kit's own
  // funnel report for the same moment is dropped in favour of this one).
  useEffect(() => {
    if (state === "working") track("paywall_shown", { where: "tool", reason: "wait" });
  }, [state]);

  const result: ReactNode =
    state === "error" ? (
      <div className="ss-result" data-result-state="error">
        <p className="ss-error" role="alert">
          {errCode === "unsupported_format" ? t.errFormat : errCode === "too_large" ? formatMessage(t.errTooLarge, { limit: "80 MB" }) : t.errDecode}
        </p>
        <p className="ss-result-empty">{t.tryAnother}</p>
      </div>
    ) : state === "working" ? (
      <div className="ss-result ss-stage" data-result-state="working">
        <p className="hd-stageline">{formatMessage(t.working, { style: styleName(t, style) })}</p>
        <div
          className="hd-bar"
          role="progressbar"
          aria-label={t.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <span style={{ width: `${progress}%` }} />
        </div>
        <OfferCard
          moment="wait"
          offer={HD_OFFER}
          title={t.offerWaitTitle}
          bullets={[t.offerWaitBullet, t.offerCompare]}
        />
      </div>
    ) : state === "success" ? (
      <div className="ss-result ss-show" data-result-state="success">
        <div className="ss-compare" ref={compareRef} style={{ gridTemplateColumns: `${seam}% calc(100% - ${seam}%)` }}>
          <figure className="ss-cmp">
            <canvas ref={beforeRef} role="img" aria-label={t.before} />
            <figcaption><span className="hd-tag">{t.before}</span></figcaption>
          </figure>
          <figure className="ss-cmp">
            <canvas ref={afterRef} role="img" aria-label={formatMessage(t.styledAria, { style: styleName(t, style) })} />
            <figcaption><span className="hd-tag">{t.after}</span></figcaption>
          </figure>
          <div className="hd-seam" style={{ left: `${seam}%` }} aria-hidden="true" />
          <div
            className="hd-handle"
            role="slider"
            tabIndex={0}
            aria-label={t.compareAria}
            aria-valuemin={18}
            aria-valuemax={82}
            aria-valuenow={Math.round(seam)}
            aria-valuetext={`${Math.round(seam)}%`}
            style={{ left: `${seam}%` }}
            onPointerDown={onHandleDown}
            onPointerMove={onHandleMove}
            onPointerUp={onHandleUp}
            onKeyDown={onHandleKey}
          />
        </div>
        <p className="hd-resultcap">{formatMessage(t.resultCap, { style: styleName(t, style) })}</p>
        <div className="hd-resultbar">
          <button type="button" className="hd-secondary" data-shipsite-export="png" onClick={() => void download()}>
            {t.download}
          </button>
        </div>
        <OfferCard
          moment="result"
          offer={HD_OFFER}
          title={t.offerTitle}
          bullets={[t.offerBullet1, t.offerBullet2, t.offerCompare]}
          workaround={t.offerWorkaround}
        />
      </div>
    ) : (
      <div className="ss-result" data-result-state="empty">
        <p className="ss-result-empty">{t.resultEmpty}</p>
      </div>
    );

  const resultOut = (
    <div data-tool-output="" data-state={state === "success" ? "done" : state} aria-live="polite">
      {result}
    </div>
  );

  return (
    <div
      className="hd-restyle"
      data-tool=""
      data-operation="room-restyle"
      data-capability="room-restyle"
      data-state={state}
      {...(state === "error" ? { "data-error": errCode } : {})}
    >
      <ToolFrame
        id="tool"
        label={t.toolLabel}
        state={state === "ready" ? "idle" : state}
        error={state === "error" ? errCode : undefined}
        input={
          <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
            <Dropzone
              over={over}
              choose={t.choose}
              file={<input id="hdFile" data-tool-input="hdfile" type="file" accept={ACCEPT} onChange={onChoose} aria-label={t.fileLabel} title="hdFile" />}
            >
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 16V4m0 0L8 8m4-4 4 4" />
                <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
              </svg>
              <p className="hd-droptext">{t.dropHint}</p>
            </Dropzone>
            {file ? (
              <p className="ss-filename">
                {file.name} ({meta})
              </p>
            ) : null}
            <div className="hd-chips" id="hdStyle" role="radiogroup" aria-label={t.styleLabel} data-tool-input="hdstyle">
              {STYLES.map((id) => (
                <label key={id} className={`hd-chip chip-${CHIP[id]}${style === id ? " is-on" : ""}`}>
                  <input
                    type="radio"
                    name="hdstyle"
                    id={`hd-style-${id}`}
                    value={id}
                    checked={style === id}
                    onChange={() => setStyle(id)}
                    className="hd-chip-input"
                  />
                  <span className="hd-chip-name">{styleName(t, id)}</span>
                  <span className="swatches" aria-hidden="true">
                    <span /><span /><span />
                  </span>
                </label>
              ))}
            </div>
            <PrimaryAction
              className="hd-primary"
              data-tool-action="primary"
              aria-disabled={state === "idle" || state === "working"}
              onClick={() => void run()}
            >
              {state === "working" ? t.primaryWorking : state === "idle" ? t.primaryAdd : t.primaryReady}
            </PrimaryAction>
            <p className="hd-privacy">{t.privacy}</p>
          </div>
        }
        result={resultOut}
      />
    </div>
  );
}
