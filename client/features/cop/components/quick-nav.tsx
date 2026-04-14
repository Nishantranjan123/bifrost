// ══════════════════════════════════════════════════════════════════════════════
//  §23  QUICK NAV PRESETS  (v6 NEW)
//  One-click fly-to for Indian maritime theatres.
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useState } from "react";
import { HUDBOX } from "../constants";
import { MapBookmark } from "../types";

interface NavPreset { label: string; center: [number, number]; zoom: number; color: string; }

const NAV_PRESETS: NavPreset[] = [
    { label: 'IN-Mainland', center: [78.5, 20.0], zoom: 5.0, color: '#ff9933' },
    { label: 'Arabian Sea', center: [65.0, 17.0], zoom: 4.8, color: '#00c8ff' },
    { label: 'Bay of Bengal', center: [87.5, 13.0], zoom: 4.8, color: '#00c8ff' },
    { label: 'Lakshadweep', center: [72.6, 10.5], zoom: 8.0, color: '#22ff88' },
    { label: 'Andaman', center: [92.7, 11.5], zoom: 7.0, color: '#22ff88' },
    { label: 'Indian Ocean', center: [75.0, 10.0], zoom: 3.8, color: '#555' },
    { label: 'Strait Malacca', center: [103.5, 2.5], zoom: 7.5, color: '#ffd700' },
    { label: 'Gulf of Aden', center: [48.0, 12.0], zoom: 6.0, color: '#ff8800' },
];

export function QuickNavPanel({ map }: { map: maplibregl.Map | null }) {
    const [open, setOpen] = useState(false);
    const [bookmarks, setBookmarks] = useState<MapBookmark[]>([]);

    const flyTo = (p: NavPreset) => {
        map?.flyTo({ center: p.center, zoom: p.zoom, duration: 1800 });
        setOpen(false);
    };

    const addBookmark = () => {
        if (!map) return;
        const c = map.getCenter();
        const name = `BKM-${bookmarks.length + 1} ${new Date().toISOString().slice(11, 16)}`;
        setBookmarks(prev => [...prev, { id: crypto.randomUUID(), name, center: [c.lng, c.lat], zoom: map.getZoom(), timestamp: Date.now() }]);
    };

    const flyToBookmark = (b: MapBookmark) => {
        map?.flyTo({ center: b.center, zoom: b.zoom, duration: 1500 });
        setOpen(false);
    };

    return (
        <div className="absolute z-30 pointer-events-auto" style={{ top: '25px', left: '8px' }}>
            {/* This is a compact nav button row */}
            <div style={{ ...HUDBOX, display: 'none' }} />
            {/* Quick nav lives in a collapsible under the map center HUD */}
            <div style={{ position: 'absolute', top: 74, left: 0 }}>
                <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 4, padding: '3px 8px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 7.5, letterSpacing: '.12em', color: '#555', border: '1px solid rgba(255,255,255,0.08)' }}>
                    ↗ NAV {open ? '▲' : '▼'}
                </button>
                {open && (
                    <div style={{ ...HUDBOX, marginTop: 2, minWidth: 168 }} className="font-mono text-[7.5px]">
                        <div className="px-2 pt-2 pb-1 text-[6.5px] tracking-widest text-zinc-600 uppercase">Theatre Presets</div>
                        {NAV_PRESETS.map(p => (
                            <button key={p.label} onClick={() => flyTo(p)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '3px 8px', fontFamily: '"Courier New",monospace', fontSize: 7.5, color: p.color, background: 'transparent', border: 'none', cursor: 'pointer', letterSpacing: '.06em' }}
                                onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                                ↗ {p.label}
                            </button>
                        ))}
                        <div className="px-2 pt-1.5 pb-1 border-t text-[6.5px] tracking-widest text-zinc-600 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Bookmarks</div>
                        {bookmarks.map(b => (
                            <div key={b.id} className="flex items-center">
                                <button onClick={() => flyToBookmark(b)} style={{ flex: 1, textAlign: 'left', padding: '2px 8px', fontFamily: '"Courier New",monospace', fontSize: 7.5, color: '#aaa', background: 'transparent', border: 'none', cursor: 'pointer' }}
                                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.05)')}
                                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                                    ✦ {b.name}
                                </button>
                                <button onClick={() => setBookmarks(p => p.filter(x => x.id !== b.id))} style={{ padding: '2px 6px', color: '#ff4444', background: 'none', border: 'none', cursor: 'pointer', fontSize: 9 }}>✕</button>
                            </div>
                        ))}
                        <div className="px-2 pb-2 pt-1 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                            <button onClick={addBookmark} style={{ width: '100%', padding: '3px', fontFamily: '"Courier New",monospace', fontSize: 7, color: '#555', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 3, cursor: 'pointer' }}>+ BOOKMARK CURRENT VIEW</button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}