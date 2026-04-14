// ══════════════════════════════════════════════════════════════════════════════
//  §20  METOC PANEL
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useState } from "react";
import { HUDBOX } from "../../constants";

const BEAUFORT: Record<number, string> = { 0: 'Calm', 1: 'Light air', 2: 'Light breeze', 3: 'Gentle', 4: 'Moderate', 5: 'Fresh', 6: 'Strong', 7: 'Near gale', 8: 'Gale', 9: 'Severe gale', 10: 'Storm', 11: 'Violent', 12: 'Hurricane' };

export function MetocPanel() {
    const [open, setOpen] = useState(false);
    const [bf, setBf] = useState(4);
    const [vis, setVis] = useState(8);
    const [waveH, setWaveH] = useState(1.8);

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#44ffee', border: '1px solid rgba(68,255,238,0.3)' }}>
                ⛅ METOC {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 240 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>METOC Status</div>
                    <div className="px-3 py-2 grid gap-1.5">
                        {[
                            ['BEAUFORT', `${bf} – ${BEAUFORT[bf]}`, '#44ffee'],
                            ['WAVE HGT', `${waveH.toFixed(1)} m`, '#00aaff'],
                            ['VISIBILITY', `${vis} nm`, vis < 3 ? '#ff4444' : '#22ff88'],
                        ].map(([k, v, c]) => (
                            <div key={k as string} className="flex justify-between">
                                <span className="text-zinc-600 text-[7px] tracking-wider">{k as string}</span>
                                <span style={{ color: c as string, fontWeight: 700, fontSize: 9 }}>{v as string}</span>
                            </div>
                        ))}
                    </div>
                    <div className="px-3 pb-2 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Adjust</div>
                        {[['Beaufort', bf, 0, 12, 1, '#44ffee', setBf], ['Vis nm', vis, 0, 30, 1, '#22ff88', setVis], ['Wave m', waveH, 0, 15, 0.1, '#00aaff', setWaveH]].map(([label, val, min, max, step, col, setter]) => (
                            <label key={label as string} className="flex justify-between mb-1 text-zinc-500">
                                {/* <span>{label as string} <span style={{ color: col as string }}>{typeof val === 'number' ? (step as number) < 1 ? (val as number).toFixed(1) : val : val}</span></span> */}
                                <input type="range" min={min as number} max={max as number} step={step as number} value={val as number} onChange={e => (setter as (v: number) => void)(+e.target.value)} style={{ width: 90, accentColor: col as string }} />
                            </label>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}