'use client';

import React, { useState } from 'react';
import { HUDBOX } from '../../constants';
import { Feather, X } from 'lucide-react';

interface BottomControlBarProps {
    children: React.ReactNode;
}

export default function BottomControlBar({ children }: BottomControlBarProps) {
    const [isExpanded, setIsExpanded] = useState(true);

    return (
        <div 
            className="absolute z-30 pointer-events-auto"
            style={{
                bottom: '12px',
                right: '12px',
                display: 'flex',
                alignItems: 'flex-end',
                gap: '4px',
            }}
        >
            {/* Collapse Button */}
            <button
                onClick={() => setIsExpanded(!isExpanded)}
                style={{
                    ...HUDBOX,
                    width: '32px',
                    height: '32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '14px',
                    color: '#22ff88',
                    cursor: 'pointer',
                    border: '1px solid rgba(34,255,136,0.4)',
                    flexShrink: 0,
                }}
                title={isExpanded ? "Collapse panel" : "Expand panel"}
            >
                {isExpanded ? <X className='size-3' /> : <Feather className='size-3' />}
            </button>

            {/* Main Control Bar */}
            <div
                style={{
                    ...HUDBOX,
                    display: isExpanded ? 'grid' : 'none',
                    gap: '6px',
                    padding: '6px 8px',
                    flexWrap: 'wrap',
                    maxWidth: 'calc(100vw - 280px)',
                    border: '1px solid rgba(34,255,136,0.35)',
                    
                }}
                className='grid-cols-5'
            >
                {children}
            </div>
        </div>
    );
}