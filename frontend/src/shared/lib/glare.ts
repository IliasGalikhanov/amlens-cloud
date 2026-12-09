/**
 * Moves the light on cards: the pointer position inside the card under it is
 * written to --gx / --gy, which the card's glare gradients in base.css read.
 */
const SURFACES = '.tile, .stat-tile, .queue-stat, .q-card, .hero, .panel';

export function trackGlare(root: Document = document) {
  root.addEventListener('pointermove', (event) => {
    const card = (event.target as Element | null)?.closest<HTMLElement>(SURFACES);
    if (!card) return;
    const box = card.getBoundingClientRect();
    card.style.setProperty('--gx', `${Math.round(event.clientX - box.left)}px`);
    card.style.setProperty('--gy', `${Math.round(event.clientY - box.top)}px`);
  }, { passive: true });
}
