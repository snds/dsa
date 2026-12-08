import * as React from "react"
import { cn } from "@unicron/ui"
import { ImageBrokenIcon } from "@/components/icons"

/** Screenshots and renders are taken at 2 device pixels per CSS pixel: drawn at half, they're their real size. */
export const DPR = 2
/** Room kept around the element in the app photo, like the render's own padding. */
const MARGIN = 6

interface Box { x: number; y: number; w: number; h: number; cw: number; ch: number }

/**
 * The element as the app draws it beside the proposal as Storybook draws it, both at their real CSS
 * size, so height, padding and type compare by eye. The photo is cropped to the element (its context
 * is one click away in the zoom view). Too wide for the card, a picture shrinks to fit and says so.
 */
export function SameScale({ app, proposed, appLabel, proposedLabel }: {
  app: { url: string; box?: Box | null; alt: string; onOpen?: () => void }
  /** undefined: no proposal to compare (gap, keep); null: there should be one and there isn't. */
  proposed?: { url: string; alt: string } | null
  appLabel: React.ReactNode
  proposedLabel?: React.ReactNode
}) {
  return (
    // One above the other, left-aligned: edges line up, and a wide element doesn't push its pair away.
    <div className="flex min-w-0 flex-col items-start gap-2" data-slot="same-scale">
      <Pane label={appLabel} kind="app">
        <button type="button" onClick={app.onOpen} disabled={!app.onOpen} className="block enabled:cursor-zoom-in" aria-label="Open the screenshot with its surroundings">
          <Crop url={app.url} box={app.box} alt={app.alt} />
        </button>
      </Pane>
      {proposed !== undefined && (
        <Pane label={proposedLabel} kind="proposed">
          {proposed ? <Natural url={proposed.url} alt={proposed.alt} />
            : <span className="grid h-12 w-40 place-items-center rounded-md border border-dashed text-[11px] text-muted-foreground"><span className="flex items-center gap-1"><ImageBrokenIcon />No rendering</span></span>}
        </Pane>
      )}
    </div>
  )
}

function Pane({ label, kind, children }: { label: React.ReactNode; kind: "app" | "proposed"; children: React.ReactNode }) {
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-1" data-pane={kind}>
      <div className="w-fit max-w-full rounded-md border bg-background p-1">{children}</div>
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted-foreground">{label}</span>
    </div>
  )
}

/** Is this picture, `width` CSS px at its real size, drawn narrower than that? */
function useShrunk(width: number | null) {
  const ref = React.useRef<any>(null)
  const [shrunk, setShrunk] = React.useState(false)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el || !width) return
    const look = () => { if (el.clientWidth > 0) setShrunk(el.clientWidth < width - 1) }
    look()
    if (typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(look)
    watch.observe(el)
    return () => watch.disconnect()
  }, [width])
  return [ref, shrunk] as const
}

const SHRUNK = <span className="block text-[10px] text-muted-foreground" data-slot="shrunk">Shown smaller, to fit</span>

/** The element and a small margin, cut from the screenshot at real size, with its box ringed. */
export function Crop({ url, box, alt }: { url: string; box?: Box | null; alt: string }) {
  const x = box ? Math.max(0, box.x - MARGIN) : 0, y = box ? Math.max(0, box.y - MARGIN) : 0
  const w = box ? Math.min(box.cw - x, box.w + MARGIN * 2) : 0, h = box ? Math.min(box.ch - y, box.h + MARGIN * 2) : 0
  const [ref, shrunk] = useShrunk(box ? w : null)
  if (!box) return <Natural url={url} alt={alt} />
  // In shares of the crop, so it all shrinks together when the crop is wider than the card.
  const across = (n: number) => `${(n / w) * 100}%`, down = (n: number) => `${(n / h) * 100}%`
  return (
    <>
      <span ref={ref} className="relative block max-w-full overflow-hidden" style={{ width: w, aspectRatio: `${w} / ${h}` }} data-scale={shrunk ? "fit" : "1"}>
        <img src={url} alt={alt} loading="lazy" className="absolute max-w-none" style={{ left: across(-x), top: down(-y), width: across(box.cw), height: down(box.ch) }} />
        <span className="pointer-events-none absolute rounded-[3px] outline-2 outline-offset-2 outline-primary/70" style={{ left: across(box.x - x), top: down(box.y - y), width: across(box.w), height: down(box.h) }} />
      </span>
      {shrunk && SHRUNK}
    </>
  )
}

/** An image at its real CSS size (its pixels over the capture's device pixel ratio), or the card's width if that's less. */
export function Natural({ url, alt }: { url: string; alt: string }) {
  const [w, setW] = React.useState<number | null>(null)
  const [ref, shrunk] = useShrunk(w ? w / DPR : null)
  return (
    <>
      <img ref={ref} src={url} alt={alt} loading="lazy" data-scale={shrunk ? "fit" : "1"} className={cn("block h-auto max-w-full", !w && "max-h-24")} style={w ? { width: w / DPR } : undefined} onLoad={ev => setW((ev.target as HTMLImageElement).naturalWidth)} />
      {shrunk && SHRUNK}
    </>
  )
}

/**
 * The element where it sits, at its real size and ringed, with the page it was on in plain words: the
 * shot's wider context crop (about 800 × 500 CSS px) when the crawler saved one, else the shot itself.
 */
export function InContext({ url, box, alt, page, caption }: { url: string; box?: Box | null; alt: string; page: string; caption?: React.ReactNode }) {
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-1" data-slot="in-context">
      <div className="w-fit max-w-full overflow-auto rounded-md border bg-background p-1" style={{ maxHeight: 520 }}>
        <span className="relative block" style={box ? { width: box.cw, height: box.ch } : undefined} data-scale="1">
          <img src={url} alt={alt} loading="lazy" className={cn("block max-w-none", box && "absolute inset-0")} style={box ? { width: box.cw, height: box.ch } : undefined} />
          {box && <span className="pointer-events-none absolute rounded-[3px] outline-2 outline-offset-2 outline-primary" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
        </span>
      </div>
      <figcaption className="text-[11px] text-muted-foreground">{caption ?? <>In context, on {page}</>}</figcaption>
    </figure>
  )
}
