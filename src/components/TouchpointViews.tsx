import React, { useState } from 'react';
import { SuperadminTouchpoints } from '@/components/SuperadminTouchpoints';
import { StaffTouchpoints } from '@/components/StaffTouchpoints';

/**
 * Two different questions, so two views rather than one blended screen:
 * "how is the whole agency doing" and "what do I personally owe this week".
 * Admins and superadmins need both; staff only ever see the second.
 */
export const TouchpointViews: React.FC<{ onOpenClient: (id: string) => void }> = ({ onOpenClient }) => {
  const [view, setView] = useState<'oversight' | 'mine'>('oversight');

  // A switch rather than two buttons: the coloured pill slides under the side
  // that is chosen, and the page below slides in from that side, so it is
  // plain which of the two you are looking at and that you have moved.
  const options: { id: 'oversight' | 'mine'; label: string }[] = [
    { id: 'oversight', label: 'All cases' },
    { id: 'mine', label: 'My cases' },
  ];
  const mine = view === 'mine';

  return (
    <div>
      <div className="mx-auto max-w-[1280px] px-4 pt-6 md:px-9 md:pt-8">
        <div
          role="tablist"
          aria-label="Whose cases"
          className="relative inline-grid grid-cols-2 rounded-full bg-muted p-1"
        >
          <span
            aria-hidden
            className={`absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-card shadow-sm transition-transform duration-300 ease-out ${
              mine ? 'translate-x-full' : 'translate-x-0'
            }`}
          />
          {options.map((o) => (
            <button
              key={o.id}
              role="tab"
              aria-selected={view === o.id}
              onClick={() => setView(o.id)}
              className={`relative z-10 w-32 rounded-full px-4 py-2 text-sm font-medium transition-colors duration-300 ${
                view === o.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <div
        key={view}
        className={`duration-300 animate-in fade-in-0 ${mine ? 'slide-in-from-right-8' : 'slide-in-from-left-8'}`}
      >
        {view === 'oversight'
          ? <SuperadminTouchpoints onOpenClient={onOpenClient} />
          : <StaffTouchpoints onOpenClient={onOpenClient} />}
      </div>
    </div>
  );
};
