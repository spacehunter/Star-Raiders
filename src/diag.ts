// Temporary on-device diagnostics (not committed): viewport numbers in an accessible label.
export function installDiag(): void {
  const el = document.createElement('button');
  el.id = 'sr-diag';
  Object.assign(el.style, { position: 'fixed', left: '0', top: '0', width: '4px', height: '4px', opacity: '0.01', zIndex: '99999', pointerEvents: 'none' });
  document.body.appendChild(el);
  const r = (e: Element | null) => {
    if (!e || (e as HTMLElement).hidden) return 'none';
    const b = e.getBoundingClientRect();
    return `${Math.round(b.left)},${Math.round(b.top)},${Math.round(b.width)}x${Math.round(b.height)}`;
  };
  const tick = () => {
    const c = document.getElementById('game-container')!;
    const vv = window.visualViewport;
    const s = [
      `DIAG iw=${innerWidth}x${innerHeight}`,
      `vv=${vv ? `${Math.round(vv.width)}x${Math.round(vv.height)}` : '-'}`,
      `de=${document.documentElement.clientWidth}x${document.documentElement.clientHeight}`,
      `c=${r(c)}`,
      `cv=${r(document.querySelector('.game-canvas'))}`,
      `att=${r(document.querySelector('.attract-console'))}`,
      `tc=${(document.querySelector('.touch-controls') as HTMLElement | null)?.dataset.mode ?? '-'}`,
      `o=${screen.orientation?.type ?? (window as any).orientation}`,
      `sa=${(window.navigator as any).standalone}`,
    ].join(' ');
    el.setAttribute('aria-label', s);
  };
  setInterval(tick, 300);
  tick();
}
