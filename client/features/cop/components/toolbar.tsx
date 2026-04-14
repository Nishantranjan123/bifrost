// ══════════════════════════════════════════════════════════════════════════════
//  §14  DRAW TOOLBAR
// ══════════════════════════════════════════════════════════════════════════════

import { HUDBOX } from "../constants";
import { DrawMode } from "../types";

const TOOLS: { mode: DrawMode; icon: string; tip: string }[] = [
    { mode: 'polygon', icon: '⬡', tip: 'Polygon / Geofence  (dbl-click to close)' },
    { mode: 'circle', icon: '◯', tip: 'Circle Zone  (click center, click edge)' },
    { mode: 'line', icon: '╱', tip: 'Line / Route  (dbl-click to finish)' },
    { mode: 'ebl', icon: '⊸', tip: 'Electronic Bearing Line  (click origin, click endpoint)' },
    { mode: 'vrm', icon: '⊙', tip: 'Variable Range Marker  (click center, click radius)' },
    { mode: 'brm', icon: '⊕', tip: 'Bearing & Range Marker  (combined EBL + VRM)' },
    { mode: 'coord-copy', icon: '⊹', tip: 'Coord Copy – click anywhere to copy lat/lng to clipboard' },
    { mode: 'loc-drop', icon: '⊛', tip: 'Drop Pin – click to drop a named location marker' },
];

export function Toolbar({ mode, onMode, onClear, showCrosshair, onCrosshairToggle }: {
    mode: DrawMode; onMode: (m: DrawMode) => void; onClear: () => void;
    showCrosshair: boolean; onCrosshairToggle: () => void;
}) {
    return (
        <div className="absolute z-30 pointer-events-auto" style={{ left: '8px', top: '50%', transform: 'translateY(-50%)' }}>
            <div style={HUDBOX} className="flex flex-col gap-0.5 p-1">
                <div className="font-mono text-[7px] tracking-widest text-zinc-600 px-1 py-0.5 uppercase select-none">Tools</div>
                {TOOLS.map(t => (
                    <button key={t.mode} title={t.tip}
                        onClick={() => onMode(mode === t.mode ? 'idle' : t.mode)}
                        className="font-mono text-base w-8 h-8 flex items-center justify-center rounded transition-all duration-100"
                        style={{
                            background: mode === t.mode ? 'rgba(255,238,68,0.18)' : 'transparent',
                            border: mode === t.mode ? '1px solid rgba(255,238,68,0.55)' : '1px solid transparent',
                            color: mode === t.mode ? '#ffee44'
                                : (t.mode === 'coord-copy' ? '#ff44cc' : t.mode === 'loc-drop' ? '#ff44cc' : '#4a4a4a'),
                            cursor: 'pointer',
                        }}>{t.icon}</button>
                ))}
                <div className="mt-0.5 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }} />
                {/* Crosshair toggle */}
                <button onClick={onCrosshairToggle} title="Toggle center crosshair"
                    className="font-mono text-xs w-8 h-8 flex items-center justify-center rounded transition-colors"
                    style={{ cursor: 'pointer', color: showCrosshair ? '#22ff88' : '#333', background: showCrosshair ? 'rgba(34,255,136,0.1)' : 'transparent', border: showCrosshair ? '1px solid rgba(34,255,136,0.3)' : '1px solid transparent' }}>
                    ✛
                </button>
                <button onClick={onClear} title="Clear all drawings"
                    className="font-mono text-xs w-8 h-8 flex items-center justify-center rounded text-red-700 hover:text-red-400 transition-colors"
                    style={{ cursor: 'pointer', border: '1px solid transparent' }}>✕</button>
            </div>
        </div>
    );
}