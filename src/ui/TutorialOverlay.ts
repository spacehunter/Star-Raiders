/**
 * The NOVICE subtitle (Part 4 bend 5; text from ui/tutorial.ts): half-size pixel text in a dim
 * colour just under the title line (or the view header, or below the chart). It never
 * covers the playfield centre or the panel.
 */
import { ROM_RGB } from '../render/palette';
import { TITLE_ZONE } from '../render/Renderer';
import { frameRect } from './layout';
import { textCanvas } from './pixelText';
import type { HintView } from './tutorial';

/** The chart's drawing in CSS pixels of the container, and the bottom of the area it sits in. */
export interface ChartBox {
  x: number;
  w: number;
  bottom: number;
  areaBottom: number;
}

export class TutorialOverlay {
  private readonly root: HTMLDivElement;
  private readonly container: HTMLElement;
  private key = '';

  constructor(container: HTMLElement) {
    this.container = container;
    this.root = document.createElement('div');
    this.root.className = 'novice-hint';
    this.root.hidden = true;
    container.appendChild(this.root);
  }

  /** The lines showing now ([] when hidden). */
  get lines(): string[] {
    return this.root.hidden ? [] : (this.root.dataset.text ?? '').split('\n').filter(Boolean);
  }

  /**
   * Show `lines` for `view` ([] hides). `chartBand` is where the chart is drawn when it is open.
   */
  update(lines: readonly string[], view: HintView, chartBand: ChartBox | null): void {
    const W = this.container.clientWidth;
    const H = this.container.clientHeight;
    const r = frameRect(W, H);
    const key = `${lines.join('\n')}|${view}|${r.x},${r.y},${r.k}|${chartBand ? `${chartBand.x},${chartBand.bottom},${chartBand.w},${chartBand.areaBottom}` : ''}`;
    if (key === this.key) return;
    this.key = key;
    if (!lines.length) {
      this.root.hidden = true;
      this.root.replaceChildren();
      return;
    }
    const width = lines.reduce((n, l) => Math.max(n, l.length), 0);
    const canvas = textCanvas(
      lines.map((l) => [[l.padStart(l.length + Math.floor((width - l.length) / 2)).padEnd(width), ROM_RGB.$AA]] as const),
      { pad: 2, bg: 'rgba(0,0,0,0.55)' }
    );
    // Never wider than the frame (or the chart): shrink the text if the half scale overshoots.
    const maxW = (view === 'CHART' && chartBand ? chartBand.w : r.w) * 0.98;
    const cssW = parseFloat(canvas.style.width);
    if (cssW > maxW) {
      canvas.style.width = `${maxW}px`;
      canvas.style.height = `${(parseFloat(canvas.style.height) * maxW) / cssW}px`;
    }
    const cssH = parseFloat(canvas.style.height);
    this.root.replaceChildren(canvas);
    this.root.dataset.text = lines.join('\n');
    let cx: number;
    let top: number;
    if (view === 'CHART') {
      // Under the chart, where the touch layout leaves room; without room it would cover the
      // grid, so the chart then shows no subtitle (the front view's already said G opens it).
      if (!chartBand || chartBand.bottom + cssH + 4 > chartBand.areaBottom) {
        this.root.hidden = true;
        this.root.replaceChildren();
        return;
      }
      cx = chartBand.x + chartBand.w / 2;
      top = chartBand.bottom + 4;
    } else {
      const zone = view === 'FRONT' ? TITLE_ZONE.FRONT : TITLE_ZONE.AFT;
      cx = r.x + r.w / 2;
      top = r.y + (zone.firstRow + zone.rows) * r.k + r.k;
    }
    this.root.style.left = `${cx}px`;
    this.root.style.top = `${top}px`;
    this.root.hidden = false;
  }

  dispose(): void {
    this.root.remove();
  }
}
