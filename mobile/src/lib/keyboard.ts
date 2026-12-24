/**
 * Space to leave for the keyboard at the bottom of a page. Some Android phones
 * shrink the window for the keyboard and some lay it over the app, so what the
 * window already gave up (`full` - `now`) is not taken a second time.
 */
export function keyboardGap(full: number, now: number, keyboard: number, navBar: number): number {
  if (keyboard <= 0) return 0;
  const gap = keyboard + navBar - Math.max(0, full - now);
  return gap > navBar ? gap : 0;
}
