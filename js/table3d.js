/* 3D extras for css/table3d.css: chip stacks, and a small tilt that follows the mouse */
const CHIPS = [["#2a62c9", "#173c80"], ["#d2452b", "#7f2413"], ["#128a5b", "#085034"], ["#23282c", "#0a0c0d"]];   // under 2bb, under 10, under 40, more
function chipStack(bb) {
  const [top, side] = CHIPS[bb < 2 ? 0 : bb < 10 ? 1 : bb < 40 ? 2 : 3], n = bb < 1 ? 1 : bb < 2 ? 2 : bb < 5 ? 3 : bb < 20 ? 4 : 5, h = 5, H = 24 + n * h;
  const disc = y => `<path d="M2 ${y}v${h}a18 10 0 0 0 36 0v-${h}" fill="${side}"/><path d="M8 ${y + 7.2}v${h}l5 1.700v-${h}zM27 ${y + 8.9}v${h}l5-1.700v-${h}z" fill="#fff" opacity=".85"/><ellipse cx="20" cy="${y}" rx="18" ry="10" fill="${top}"/>`;
  const y0 = 11, all = Array.from({ length: n }, (_, k) => disc(y0 + (n - 1 - k) * h)).join("");
  return `<svg viewBox="0 0 40 ${H}" aria-hidden="true">${all}<ellipse cx="20" cy="${y0}" rx="14.5" ry="7.8" fill="none" stroke="#fff" stroke-width="3.6" stroke-dasharray="7.2 7.2"/><ellipse cx="20" cy="${y0}" rx="8.5" ry="4.6" fill="#fff"/></svg>`;
}
if (matchMedia("(hover:hover) and (prefers-reduced-motion:no-preference)").matches) addEventListener("mousemove", e => {
  const s = document.documentElement.style; s.setProperty("--ry", ((e.clientX / innerWidth - .5) * 9).toFixed(2) + "deg"); s.setProperty("--rx", ((.5 - e.clientY / innerHeight) * 7).toFixed(2) + "deg");
}, { passive: true });
