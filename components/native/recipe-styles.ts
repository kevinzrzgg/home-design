// The site's own visual recipe, written by the design stage and owned by the
// site's engineer from then on. PageRenderer links it in every page's <head>.
// The page's geometry is the platform's layout kit (app/frame.css); the site's
// look is this recipe and the styles its engineer writes. Rules that fetch,
// execute or cover the page are not allowed in it.
export const recipeStyles: string = ":root{--background:#d9a441;--surface:#f7f1e3;--text:#16343a;--accent:#16343a;--on-accent:#f7f1e3;--secondary:#7a5a12;--radius:14px}\nbody{font-family:'Be Vietnam Pro',system-ui,sans-serif;line-height:1.6;color:var(--text)}\nh1,h2,h3{font-family:'Zilla Slab',Georgia,serif;font-weight:600;letter-spacing:0}\n.ss-primary{border-radius:10px;background:var(--accent);color:var(--on-accent)}\n.ss-primary[aria-disabled=\"true\"]{opacity:.55}\n.ss-primary:hover{background:#0f262b}\n.ss-primary:focus-visible{outline:3px solid var(--secondary);outline-offset:2px}\n.ss-drop{border-radius:14px;border:2px dashed var(--text)}\n.ss-drop:hover,.ss-drop.is-over{background:#efe4c8}\n[data-seam]{cursor:ew-resize}";
