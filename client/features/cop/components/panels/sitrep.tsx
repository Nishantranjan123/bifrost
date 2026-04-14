// ══════════════════════════════════════════════════════════════════════════════
//  §21  SITREP PANEL
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useMemo, useState } from "react";
import { Contact, ThreatCon, Waypoint } from "../../types";
import { HUDBOX } from "../../constants";

export function SitrepPanel({ contacts, waypoints, threatcon }: { contacts: Contact[]; waypoints: Waypoint[]; threatcon: ThreatCon }) {
    const [open, setOpen] = useState(false);
    const [copied, setCopied] = useState(false);

    const sitrep = useMemo(() => {
        const now = new Date();
        const utc = now.toISOString().slice(0, 19).replace('T', ' ') + 'Z';
        const hostile = contacts.filter(c => c.type === 'HOSTILE');
        const unknown = contacts.filter(c => c.type === 'UNKNOWN');
        const friend = contacts.filter(c => c.type === 'FRIEND');
        return `SITREP – INDIAN COAST GUARD COP\nDTG: ${utc}\nTHREATCON: ${threatcon}\n──────────────────────────────\nSITUATION:\n${friend.length} FRIENDLY assets tracked.\n${unknown.length} UNKNOWN contacts require ID.\n${hostile.length > 0 ? `${hostile.length} HOSTILE contacts – immediate action.` : 'No confirmed hostile contacts.'}\n\nFRIENDLY ASSETS:\n${friend.length ? friend.map(c => `  - ${c.name}  ${c.lat.toFixed(3)}°N ${c.lng.toFixed(3)}°E`).join('\n') : '  None tracked.'}\n\nUNKNOWN/HOSTILE:\n${[...unknown, ...hostile].length ? [...unknown, ...hostile].map(c => `  [${c.type}] ${c.name}  ${c.lat.toFixed(3)}°N ${c.lng.toFixed(3)}°E`).join('\n') : '  None.'}\n\nMISSION WAYPOINTS: ${waypoints.length}\n${waypoints.map((w, i) => `  WP${i + 1}: ${w.name}  ${w.lat.toFixed(4)}°N ${w.lng.toFixed(4)}°E`).join('\n') || '  No active mission.'}\n──────────────────────────────\nEND SITREP`;
    }, [contacts, waypoints, threatcon]);

    const copy = () => { navigator.clipboard.writeText(sitrep).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); };

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#bb44ff', border: '1px solid rgba(187,68,255,0.3)' }}>
                ≡ SITREP {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 360 }} className="font-mono text-[8.5px]">
                    <div className="flex justify-between items-center px-3 py-2 border-b" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <span className="text-[7px] tracking-widest text-zinc-500 uppercase">Situation Report</span>
                        <button onClick={copy} style={{ cursor: 'pointer', padding: '2px 8px', background: copied ? 'rgba(34,255,136,0.12)' : 'rgba(187,68,255,0.10)', border: `1px solid ${copied ? 'rgba(34,255,136,0.4)' : 'rgba(187,68,255,0.35)'}`, borderRadius: 3, color: copied ? '#22ff88' : '#bb44ff', fontFamily: '"Courier New",monospace', fontSize: 8 }}>{copied ? 'COPIED ✓' : 'COPY'}</button>
                    </div>
                    <pre style={{ padding: '10px 12px', color: '#aaa', fontSize: 7.5, lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowY: 'auto', maxHeight: 340 }}>{sitrep}</pre>
                </div>
            )}
        </div>
    );
}