// ══════════════════════════════════════════════════════════════════════════════
//  §3  DYNAMIC GRID CANVAS
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useCallback, useEffect, useRef } from "react";

function gridStep(z: number): number {
    if (z < 2) return 30; if (z < 3) return 15; if (z < 4) return 10;
    if (z < 5) return 5; if (z < 6.5) return 2; if (z < 8) return 1;
    if (z < 10) return 0.5; if (z < 12) return 0.25; if (z < 14) return 0.1;
    if (z < 16) return 0.05; return 0.01;
}

function dmsLabel(val: number, axis: 'lat' | 'lng'): string {
    const abs = Math.abs(val); const d = Math.floor(abs);
    const mf = (abs - d) * 60; const m = Math.floor(mf);
    const s = Math.round((mf - m) * 60);
    const dir = axis === 'lat' ? (val >= 0 ? 'N' : 'S') : (val >= 0 ? 'E' : 'W');
    if (m === 0 && s === 0) return `${d}°${dir}`;
    if (s === 0) return `${d}°${m}'${dir}`;
    return `${d}°${m}'${s}"${dir}`;
}

export function GridCanvas({ map }: { map: maplibregl.Map }) {
    const cvs = useRef<HTMLCanvasElement>(null);

    const paint = useCallback(() => {
        const el = cvs.current; if (!el) return;
        const ctx = el.getContext('2d'); if (!ctx) return;
        const W = el.width; const H = el.height;
        ctx.clearRect(0, 0, W, H);

        const z = map.getZoom(); const step = gridStep(z);
        const b = map.getBounds();
        const W_ = b.getWest(); const E_ = b.getEast();
        const S_ = Math.max(b.getSouth(), -85); const N_ = Math.min(b.getNorth(), 85);
        const lng0 = Math.floor(W_ / step) * step;
        const lat0 = Math.floor(S_ / step) * step;

        ctx.save();
        ctx.strokeStyle = 'rgba(26,175,220,0.10)'; ctx.lineWidth = 0.6;
        ctx.setLineDash([3, 4]);
        let c = 0;
        for (let lng = lng0; lng <= E_ + step && c < 80; lng = +(lng + step).toFixed(9), c++) {
            const p = map.project([lng, N_]); const q = map.project([lng, S_]);
            ctx.beginPath(); ctx.moveTo(p.x, 0); ctx.lineTo(q.x, H); ctx.stroke();
        }
        c = 0;
        for (let lat = lat0; lat <= N_ + step && c < 80; lat = +(lat + step).toFixed(9), c++) {
            if (lat < -85 || lat > 85) continue;
            const p = map.project([W_, lat]); const q = map.project([E_, lat]);
            ctx.beginPath(); ctx.moveTo(0, p.y); ctx.lineTo(W, q.y); ctx.stroke();
        }
        ctx.restore();

        ctx.setLineDash([]);
        ctx.font = '9px "Courier New", monospace';
        const midLat = (N_ + S_) / 2; const midLng = (W_ + E_) / 2;

        for (let lng = lng0; lng <= E_ + step; lng = +(lng + step).toFixed(9)) {
            const p = map.project([lng, midLat]);
            if (p.x < 52 || p.x > W - 52) continue;
            const lbl = dmsLabel(+lng.toFixed(8), 'lng');
            ctx.textAlign = 'center';
            ctx.lineWidth = 2.8; ctx.strokeStyle = 'rgba(0,0,0,0.95)';
            ctx.strokeText(lbl, p.x, H - 12);
            ctx.fillStyle = 'rgba(26,175,220,0.80)'; ctx.fillText(lbl, p.x, H - 12);
        }
        for (let lat = lat0; lat <= N_ + step; lat = +(lat + step).toFixed(9)) {
            if (lat < -85 || lat > 85) continue;
            const p = map.project([midLng, lat]);
            if (p.y < 14 || p.y > H - 28) continue;
            const lbl = dmsLabel(+lat.toFixed(8), 'lat');
            ctx.textAlign = 'left';
            ctx.lineWidth = 2.8; ctx.strokeStyle = 'rgba(0,0,0,0.95)';
            ctx.strokeText(lbl, 5, p.y + 4);
            ctx.fillStyle = 'rgba(26,175,220,0.80)'; ctx.fillText(lbl, 5, p.y + 4);
        }
    }, [map]);

    useEffect(() => {
        const el = cvs.current; if (!el) return;
        const cnt = map.getContainer();
        const sync = () => { el.width = cnt.clientWidth; el.height = cnt.clientHeight; paint(); };
        sync();
        map.on('move', paint); map.on('zoom', paint); map.on('resize', sync);
        return () => { map.off('move', paint); map.off('zoom', paint); map.off('resize', sync); };
    }, [map, paint]);

    return <canvas ref={cvs} className="absolute inset-0 pointer-events-none" style={{ zIndex: 20 }} />;
}