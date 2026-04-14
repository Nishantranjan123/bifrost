// ══════════════════════════════════════════════════════════════════════════════
//  §15  LEGEND PANEL
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useState } from "react";
import { HUDBOX, LAYER_SPECS } from "../constants";
import { LayerLoadState, LoadStatus } from "../types";
import { Dot } from "./LayersHelpers";

export function ToggleSwitch({ on, onClick }: { on: boolean; onClick: () => void }) {
    return (
        <button onClick={onClick} title={on ? 'Hide layer' : 'Show layer'}
            style={{ cursor: 'pointer', width: 22, height: 12, borderRadius: 6, background: on ? 'rgba(34,255,136,0.35)' : 'rgba(255,255,255,0.08)', border: `1px solid ${on ? 'rgba(34,255,136,0.6)' : 'rgba(255,255,255,0.12)'}`, position: 'relative', flexShrink: 0, transition: 'background 0.18s', padding: 0 }}>
            <span style={{ position: 'absolute', top: 1, left: on ? 11 : 1, width: 8, height: 8, borderRadius: '50%', background: on ? '#22ff88' : '#444', transition: 'left 0.18s', boxShadow: on ? '0 0 4px #22ff88' : 'none', display: 'block' }} />
        </button>
    );
}

export function Legend({ state, showControls, visible, onToggle, onTileToggle }: { state: LayerLoadState; showControls: boolean; visible: Record<string, boolean>; onToggle: (srcId: string) => void; onTileToggle: (srcId: string) => void; }) {
    const [open, setOpen] = useState(true);
    const totalOk = Object.values(state).filter(v => v === 'ok').length;
    const totalLoading = Object.values(state).filter(v => v === 'loading').length;

    return (
        <div className="absolute top-8 z-30 pointer-events-auto" style={{ right: showControls ? '52px' : '8px' }}>
            <div style={{ ...HUDBOX, minWidth: 188 }} className="font-mono text-[8.5px] leading-relaxed px-3 py-2">
                <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[7.5px] tracking-[0.18em] text-zinc-500 uppercase">
                        Layer Legend &nbsp;
                        <span className="text-emerald-700">{totalOk}/{LAYER_SPECS.length}</span>
                        {totalLoading > 0 && <span className="text-amber-500 animate-pulse"> ↻</span>}
                    </span>
                    <button onClick={() => setOpen(o => !o)} className="text-zinc-600 hover:text-zinc-300 text-[10px] ml-2 leading-none" style={{ cursor: 'pointer', border: 'none', background: 'transparent' }}>{open ? '▲' : '▼'}</button>
                </div>
                {open && <>
                    {LAYER_SPECS.filter(s => s.kind === 'zone' || s.kind === 'tile').map(sp => (
                        <div key={sp.srcId} className="flex items-center gap-1.5 mb-[3px]">
                            <svg width="24" height="9" className="shrink-0" style={{ opacity: visible[sp.srcId] ? 1 : 0.3 }}>
                                {sp.fill && <rect x="0" y="0" width="24" height="9" fill={sp.color} fillOpacity={(sp.fillAlpha ?? 0.05) * 3} />}
                                <line x1="0" y1="4.5" x2="24" y2="4.5" stroke={sp.color} strokeWidth={sp.lineWidth ?? 0.9} strokeDasharray={sp.dash?.join(' ') || '0'} />
                            </svg>
                            <span className="text-zinc-300 flex-1" style={{ opacity: visible[sp.srcId] ? 1 : 0.35 }}>{sp.label}</span>
                            <Dot s={sp.kind === 'tile' ? 'ok' : state[sp.srcId] as LoadStatus} />
                            <ToggleSwitch on={visible[sp.srcId]} onClick={() => {
                                if (sp.kind === 'tile') {
                                    onToggle(sp.srcId)
                                    onTileToggle(sp.srcId)
                                } else
                                    onToggle(sp.srcId)
                            }} />
                        </div>
                    ))}
                    <div className="my-1.5 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }} />
                    <div className="flex items-center gap-1.5 mb-[3px]">
                        <svg width="24" height="9" className="shrink-0">
                            <rect x="0" y="1" width="24" height="7" fill="rgba(100,180,255,0.22)" stroke="rgba(100,180,255,0.5)" strokeWidth="0.5" />
                        </svg>
                        <span className="text-zinc-300 flex-1">OpenSeaMap</span>
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: '#22ff88', boxShadow: '0 0 4px #22ff88' }} />
                        <div style={{ width: 22 }} />
                    </div>
                    {LAYER_SPECS.filter(s => s.kind === 'poi').map(sp => (
                        <div key={sp.srcId} className="flex items-center gap-1.5 mb-[3px]">
                            <svg width="24" height="9" className="shrink-0" style={{ opacity: visible[sp.srcId] ? 1 : 0.3 }}>
                                <circle cx="5" cy="4.5" r="3.5" fill={sp.color} />
                            </svg>
                            <span className="text-zinc-300 flex-1" style={{ opacity: visible[sp.srcId] ? 1 : 0.35 }}>{sp.label}</span>
                            <Dot s={state[sp.srcId] as LoadStatus} />
                            <ToggleSwitch on={visible[sp.srcId]} onClick={() => onToggle(sp.srcId)} />
                        </div>
                    ))}
                    {/* <div className="mt-1.5 text-zinc-700 text-[7px] leading-snug border-t pt-1" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <span style={{ color: '#ff9933' }}>■ IND</span> vivid · foreign dynamic-color<br />
                        /public/maritime/ (static) · WGS-84
                    </div> */}
                </>}
            </div>
        </div>
    );
}