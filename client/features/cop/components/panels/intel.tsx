'use client'

import { useState } from "react";
import { HUDBOX } from "../../constants";
import { IntelItem } from "../../types";

const PRIO_COLOR: Record<IntelItem['priority'], string> = { LOW: '#22ff88', MEDIUM: '#ffd700', HIGH: '#ff8800', FLASH: '#ff2244' };
const DEMO_INTEL: IntelItem[] = [
    { id: '1', time: '19:42', priority: 'HIGH', category: 'SIGINT', text: 'Anomalous comms intercept bearing 142° Indian Ocean; non-standard maritime freq 156.3 MHz' },
    { id: '2', time: '19:38', priority: 'FLASH', category: 'AIS', text: 'MMSI 419087432 "MV SHADOW" dark contact detected – GPS spoofing signature confirmed' },
    { id: '3', time: '19:11', priority: 'MEDIUM', category: 'HUMINT', text: 'Source: fishing vessel crew reported unfamiliar fast-mover near Indira Point 04:00L' },
    { id: '4', time: '18:47', priority: 'LOW', category: 'OSINT', text: 'Vessel registry check: 3 vessels in EEZ with expired NOC – flagged for verification' },
];

export function IntelPanel() {
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<IntelItem[]>(DEMO_INTEL);
    const [newPrio, setNewPrio] = useState<IntelItem['priority']>('MEDIUM');
    const [newCat, setNewCat] = useState('');
    const [newText, setNewText] = useState('');

    const addItem = () => {
        if (!newText.trim()) return;
        const now = new Date();
        const time = now.toISOString().slice(11, 16);
        setItems(prev => [{ id: crypto.randomUUID(), time, priority: newPrio, category: newCat || 'MISC', text: newText }, ...prev]);
        setNewText(''); setNewCat('');
    };

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#ff8800', border: '1px solid rgba(255,136,0,0.3)' }}>
                ◈ INTEL {items.some(i => i.priority === 'FLASH') ? <span style={{ color: '#ff2244', fontSize: 7, border: '1px solid #ff224455', borderRadius: 2, padding: '0 3px', marginLeft: 2 }}>FLASH</span> : ''} {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 320, maxHeight: 380 }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Intel Feed</div>
                    <div style={{ maxHeight: 200, overflowY: 'auto' }}>
                        {items.map(item => (
                            <div key={item.id} className="px-3 py-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                                <div className="flex items-center gap-1.5 mb-0.5">
                                    <span className="text-zinc-600 tabular-nums">{item.time}</span>
                                    <span style={{ color: PRIO_COLOR[item.priority], fontSize: 7, fontWeight: 700, border: `1px solid ${PRIO_COLOR[item.priority]}44`, borderRadius: 2, padding: '0 3px' }}>{item.priority}</span>
                                    <span className="text-zinc-500 text-[7px]">{item.category}</span>
                                </div>
                                <div className="text-zinc-300 leading-snug">{item.text}</div>
                            </div>
                        ))}
                    </div>
                    <div className="px-3 pb-3 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Log Report</div>
                        <div className="flex gap-1 mb-1.5">
                            {(['LOW', 'MEDIUM', 'HIGH', 'FLASH'] as IntelItem['priority'][]).map(p => (
                                <button key={p} onClick={() => setNewPrio(p)} style={{ cursor: 'pointer', flex: 1, padding: '2px 0', borderRadius: 2, fontFamily: '"Courier New",monospace', fontSize: 6.5, fontWeight: 700, color: PRIO_COLOR[p], background: newPrio === p ? `${PRIO_COLOR[p]}18` : 'transparent', border: `1px solid ${newPrio === p ? PRIO_COLOR[p] + '55' : 'rgba(255,255,255,0.07)'}` }}>{p}</button>
                            ))}
                        </div>
                        <input value={newCat} onChange={e => setNewCat(e.target.value)} placeholder="Category" style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <textarea value={newText} onChange={e => setNewText(e.target.value)} placeholder="Intel text…" rows={2} style={{ width: '100%', marginBottom: 6, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff', resize: 'vertical' }} />
                        <button onClick={addItem} style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(255,136,0,0.10)', border: '1px solid rgba(255,136,0,0.35)', borderRadius: 3, color: '#ff8800', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>+ LOG REPORT</button>
                    </div>
                </div>
            )}
        </div>
    );
}