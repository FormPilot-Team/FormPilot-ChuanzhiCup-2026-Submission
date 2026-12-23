/** Head and shoulders with an arrow for each part of the lesson. */
export function LessonIcon({ step, className }: { step: string; className?: string }) {
  const shoulders = 'M10 42c1.6-7.4 6.6-11 14-11s12.4 3.6 14 11'
  return (
    <svg viewBox="0 0 48 48" className={className} fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {step === 'breathe' || step === 'settle' ? <><circle cx="24" cy="24" r="8" /><circle cx="24" cy="24" r="17" opacity={step === 'settle' ? 0.45 : 1} strokeDasharray={step === 'settle' ? '5 8' : undefined} /></>
        : step === 'turn' ? <><circle cx="24" cy="17" r="7" /><path d={shoulders} /><path d="M12 13c-3 1.6-4.6 3.4-4.6 5.4M36 13c3 1.6 4.6 3.4 4.6 5.4M4.6 14.6l2.8 4 4-2.4M43.4 14.6l-2.8 4-4-2.4" /></>
          : step === 'tilt' ? <><circle cx="29" cy="17" r="7" /><path d={shoulders} /><path d="M24 31l2.4-7M37 9c3 2.2 4.6 5.6 4.4 10M37.6 17.4l3.8 2 2.6-3.6" /></>
            : step === 'shrug' ? <><circle cx="24" cy="15" r="7" /><path d="M9 43c.6-9 3-15 7-15 2.6 0 4.6 3 8 3s5.4-3 8-3c4 0 6.4 6 7 15" /><path d="M6.5 23v-9M3 17.2l3.5-3.6 3.5 3.6M41.5 23v-9M38 17.2l3.5-3.6 3.5 3.6" /></>
              : <><circle cx="24" cy="20" r="7" /><path d={shoulders} /><path d="M37 8v12M33 16.5l4 4 4-4" /></>}
    </svg>
  )
}
