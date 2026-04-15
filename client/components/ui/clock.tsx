'use client';

import { Clock } from 'lucide-react';
import React, { useEffect, useState } from 'react';

interface ClockProps {
  className?: string;
  showLoading?: boolean;
  anyLoading?: boolean;
}

/**
 * Tactical Military Clock – shows UTC + IST time
 * Professional monospace styling matching your COP UI
 */
export default function TClock({ 
  className = "", 
  showLoading = true, 
  anyLoading = false 
}: ClockProps) {
  
  const [clock, setClock] = useState('');

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const utc = now.toISOString().slice(11, 19);
      
      // IST = UTC + 5:30
      const istDate = new Date(now.getTime() + 5.5 * 3600 * 1000);
      const ist = istDate.toISOString().slice(11, 19);

      setClock(`UTC ${utc}  ·  IST ${ist}`);
    };

    tick(); // Initial call
    const timer = setInterval(tick, 1000);

    return () => clearInterval(timer);
  }, []);

  return (
    <div className={`pointer-events-none ${className}`}>
      <div 
        style={{
          background: 'rgba(4,10,8,0.96)',
          fontSize: '10.5px',
          color: '#cccccc',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          boxShadow: '0 0 12px rgba(34,255,136,0.08)',
          whiteSpace: 'nowrap',
          marginTop: '3px',
        }}
      >
        
        <span className="text-zinc-200 tracking-[0.5px] flex items-center justify-center">{clock}</span>

        {showLoading && anyLoading && (
          <span className="text-amber-400 animate-pulse text-[8px] ml-1">↻ LOADING</span>
        )}
      </div>
    </div>
  );
}