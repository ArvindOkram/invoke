import { useEffect, useRef, useState } from 'react';
import { Icon, toast } from './ui';

const WIDTHS = [{ id: 375, label: 'Mobile' }, { id: 768, label: 'Tablet' }, { id: 1440, label: 'Desktop' }] as const;
const BACKS = ['light', 'dark', 'checker'] as const;

/**
 * Previews an SVG or HTML file from the session folder. Pages render at real device widths and are
 * scaled to fit the panel; logos can be checked on light, dark and transparent backgrounds.
 */
export function DesignPreview({ sessionId, path, tick }: { sessionId: string; path: string; tick?: number }) {
  const src = `/api/sessions/${sessionId}/raw/${path.split('/').map(encodeURIComponent).join('/')}`;
  const isSvg = /\.svg$/i.test(path);
  const [width, setWidth] = useState<number>(375);
  const [back, setBack] = useState<(typeof BACKS)[number]>('light');
  const box = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(320);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const bust = `?v=${tick ?? 0}`;
  const scale = Math.min(1, boxW / width);

  return (
    <div className="dprev">
      <div className="dprev-bar">
        {isSvg
          ? <div className="segmented">{BACKS.map(b => <button key={b} className={back === b ? 'on' : ''} onClick={() => setBack(b)}>{b[0].toUpperCase() + b.slice(1)}</button>)}</div>
          : <div className="segmented">{WIDTHS.map(w => <button key={w.id} className={width === w.id ? 'on' : ''} onClick={() => setWidth(w.id)} title={`${w.id}px wide`}>{w.label}</button>)}</div>}
        <a className="small-btn" href={src} target="_blank" rel="noreferrer"><Icon name="external" size={12} />Open</a>
        {isSvg && <button className="small-btn" onClick={async () => {
          const res = await fetch(src);
          if (!res.ok) { toast('Could not read the SVG'); return; }
          await navigator.clipboard.writeText(await res.text()); toast('SVG copied: paste it into Figma or Illustrator');
        }}><Icon name="copy" size={12} />Copy SVG</button>}
      </div>
      <div className="dprev-stage" ref={box}>
        {isSvg ? (
          <div className={`dprev-svg back-${back}`}>
            <img src={src + bust} alt={`Preview of ${path}`} />
            <div className="dprev-sizes" aria-label="Small sizes">
              {[64, 32, 16].map(n => <img key={n} src={src + bust} width={n} height={n} alt="" title={`${n}px`} />)}
            </div>
          </div>
        ) : (
          <div className="dprev-frame" style={{ height: 640 * scale }}>
            <iframe title={`Preview of ${path}`} src={src + bust} sandbox="allow-scripts"
              style={{ width, height: 640, transform: `scale(${scale})` }} />
          </div>
        )}
      </div>
      {!isSvg && <p className="muted small">{width}px wide{scale < 1 ? `, shown at ${Math.round(scale * 100)}%` : ''}. Scroll inside the frame to see the whole page.</p>}
      {isSvg && <p className="muted small">The small sizes show how it reads as an app icon or favicon.</p>}
    </div>
  );
}
