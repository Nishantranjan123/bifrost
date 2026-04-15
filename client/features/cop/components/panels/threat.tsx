// ══════════════════════════════════════════════════════════════════════════════
//  §16  THREAT DASHBOARD PANEL
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useState } from "react";
import { ThreatCon } from "../../types";
import { HUDBOX } from "../../constants";

const THREATCON_COLOR: Record<ThreatCon, string> = { LOW: '#22ff88', BRAVO: '#ffd700', CHARLIE: '#ff8800', DELTA: '#ff2244' };
const THREATCON_BG: Record<ThreatCon, string> = { LOW: 'rgba(34,255,136,0.08)', BRAVO: 'rgba(255,215,0,0.10)', CHARLIE: 'rgba(255,136,0,0.12)', DELTA: 'rgba(255,34,68,0.14)' };
const DEMO_ALERTS = [
    { time: '19:38', text: 'Vessel MMSI 419000123 entered CZ without AIS ping', level: 'HIGH' },
    { time: '19:22', text: 'Radar contact bearing 245° speed 18kn unidentified', level: 'MEDIUM' },
    { time: '18:55', text: 'MPA boundary violation – fishing vessel near Lakshadweep', level: 'HIGH' },
    { time: '18:31', text: 'FIR deviation – commercial flight AC-337 route anomaly', level: 'LOW' },
    { time: '17:44', text: 'IMBL crossing confirmed, INS Vikramaditya responded', level: 'MEDIUM' },
];

export function ThreatPanel() {
    const [open, setOpen] = useState(false);
    const [threatcon, setThreatcon] = useState<ThreatCon>('LOW');

    const col = THREATCON_COLOR[threatcon];
    return (
        <div className="relative z-30 pointer-events-auto">
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 8, padding: '5px 12px', border: `1px solid ${col}44`, background: THREATCON_BG[threatcon], cursor: 'pointer',fontSize: 11, letterSpacing: '', fontWeight: 700, color: col }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: col, boxShadow: `0 0 6px ${col}`, display: 'inline-block' }} />
                THREAT: {threatcon}
                <span style={{ fontSize: 8, opacity: 0.5 }}>{open ? '▲' : '▼'}</span>
            </button>
            {open && (
                <div style={{ ...HUDBOX, marginTop: 2, minWidth: 310, maxWidth: 380 }} className="font-mono text-[8.5px] absolute right-0 bg-background/95 backdrop-blur-sm border border-white/10 rounded">
                    <div className="flex gap-1 px-3 pt-2 pb-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        {(['LOW', 'BRAVO', 'CHARLIE', 'DELTA'] as ThreatCon[]).map(t => (
                            <button key={t} onClick={() => setThreatcon(t)} style={{ cursor: 'pointer', flex: 1, padding: '3px 0', borderRadius: 3, fontFamily: '"Courier New",monospace', fontSize: 8, fontWeight: 700, letterSpacing: '.1em', background: threatcon === t ? THREATCON_BG[t] : 'transparent', border: `1px solid ${threatcon === t ? THREATCON_COLOR[t] + '88' : 'rgba(255,255,255,0.08)'}`, color: THREATCON_COLOR[t] }}>{t}</button>
                        ))}
                    </div>
                    <div className="px-3 py-2">
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mb-1.5">Recent Alerts</div>
                        {DEMO_ALERTS.map((a, i) => (
                            <div key={i} className="flex gap-2 mb-1 items-start">
                                <span className="text-zinc-600 shrink-0 tabular-nums">{a.time}</span>
                                <span style={{ color: a.level === 'HIGH' ? '#ff4444' : a.level === 'MEDIUM' ? '#ffaa00' : '#22ff88', fontSize: 7 }} className="shrink-0 font-bold mt-px">{a.level}</span>
                                <span className="text-zinc-400 leading-snug">{a.text}</span>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

import { createPortal } from "react-dom";
import { useEffect } from "react";

export function ThreatAlertBanner({
    threats,
    onClear,
    onThreatClick
}: {
    threats: Array<{ id: string; name: string; behavior: string; riskScore: number; lat: number; lng: number }>;
    onClear: () => void;
    onThreatClick: (lng: number, lat: number) => void;
}) {
    const [open, setOpen] = useState(false);
    const [portalEl, setPortalEl] = useState<HTMLElement | null>(null);

    useEffect(() => {
        setPortalEl(document.getElementById('map-threats-portal'));
    }, []);

    // Also auto-open when a new threat is detected? We can just leave it for now.
    useEffect(() => {
        if (threats.length > 0) setOpen(true);
        else setOpen(false);
    }, [threats.length]);

    if (!portalEl || threats.length === 0) return null;

    return createPortal(
        <div className="relative z-50 pointer-events-auto">
            <button onClick={() => setOpen(o => !o)} 
                style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 8, padding: '5px 12px', border: '1px solid rgba(255,34,68,0.4)', background: 'rgba(255,34,68,0.1)', cursor: 'pointer', fontSize: 11, fontWeight: 700, color: '#ff2244' }}>
                <span className="animate-pulse">🚨</span> THREAT DETECTIONS ({threats.length})
                <span style={{ fontSize: 8, opacity: 0.5 }}>{open ? '▲' : '▼'}</span>
            </button>
            
            {open && (
                <div style={{ ...HUDBOX, marginTop: 2, minWidth: 310, maxWidth: 380 }} className="font-mono text-[8.5px] absolute right-0 bg-background/95 backdrop-blur-sm border border-white/10 rounded">
                    <div className="flex gap-1 px-3 pt-2 pb-1.5 border-b justify-between items-center" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div style={{ fontSize: '8px', color: '#ff2244', fontWeight: 700 }}>ACTIVE THREATS</div>
                        <button onClick={onClear} style={{ background: 'none', border: '1px solid rgba(255,34,68,0.3)', borderRadius: 2, color: '#ff2244', fontSize: 7, cursor: 'pointer', padding: '1px 5px' }}>CLEAR</button>
                    </div>
                    <div className="px-3 py-2" style={{ maxHeight: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {threats.map(t => (
                            <div key={t.id} onClick={() => onThreatClick(t.lng, t.lat)} style={{ padding: '5px 8px', background: 'rgba(255,34,68,0.1)', border: '1px solid rgba(255,34,68,0.3)', borderRadius: 2, cursor: 'pointer' }}>
                                <div style={{ color: '#ff2244', fontSize: '8.5px', fontWeight: 700 }}>{t.name}</div>
                                <div style={{ color: '#ffaa00', fontSize: '7.5px', marginTop: '2px' }}>⚠ {t.behavior}</div>
                                <div style={{ color: '#22ff88', fontSize: '7px', marginTop: '1px' }}>Risk: {t.riskScore}</div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>,
        portalEl
    );
}