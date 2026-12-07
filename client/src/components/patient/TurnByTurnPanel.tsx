import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, ArrowUp, ArrowUpDown, ArrowUpLeft, ArrowUpRight,
  Check, Footprints, MapPin, Navigation2, Pause, RotateCcw, TrendingUp, Volume2,
} from 'lucide-react';
import type { Direction, RouteStep } from '@destinofy/shared';
import { useSpeechSynthesis } from '@/hooks/useSpeechSynthesis';
import { cn } from '@/lib/utils';

const D = {
  surface:  '#0f1a2e',
  border:   '#1e2d42',
  text:     '#e2e8f0',
  muted:    '#64748b',
  subtle:   '#1a2840',
} as const;

function StepIcon({ direction, type }: { direction?: Direction; type: RouteStep['type'] }) {
  if (type === 'start')  return <Navigation2 className="h-5 w-5" />;
  if (type === 'arrive') return <MapPin className="h-5 w-5" />;
  if (type === 'lift')   return <ArrowUpDown className="h-5 w-5" />;
  if (type === 'stairs') return <TrendingUp className="h-5 w-5" />;
  switch (direction) {
    case 'left':         return <ArrowLeft className="h-5 w-5" />;
    case 'right':        return <ArrowRight className="h-5 w-5" />;
    case 'slight-left':  return <ArrowUpLeft className="h-5 w-5" />;
    case 'slight-right': return <ArrowUpRight className="h-5 w-5" />;
    case 'u-turn':       return <RotateCcw className="h-5 w-5" />;
    default:             return <ArrowUp className="h-5 w-5" />;
  }
}

interface Props {
  steps: RouteStep[];
  totalDistanceM: number;
  estimatedMinutes: number;
  language?: string;
  completedStepIndex?: number;
  onCompleteStep?: (idx: number) => void;
}

export function TurnByTurnPanel({ steps, totalDistanceM, estimatedMinutes, language = 'en-US', completedStepIndex = 0, onCompleteStep }: Props) {
  const speech = useSpeechSynthesis();
  const [voiceMode, setVoiceMode] = useState(false);
  const voiceModeRef = useRef(false);

  // The step the user is currently navigating toward
  const activeStep = steps[completedStepIndex + 1];

  // Keep ref in sync so the completedStepIndex effect can read it without stale closure
  useEffect(() => { voiceModeRef.current = voiceMode; }, [voiceMode]);

  // When user marks a step complete, auto-speak the next step if voice mode is on
  useEffect(() => {
    if (!voiceModeRef.current) return;
    const next = steps[completedStepIndex + 1];
    if (!next) return;
    const id = setTimeout(() => speech.speak(next.text, { language }), 500);
    return () => clearTimeout(id);
  }, [completedStepIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleVoice = useCallback(() => {
    if (voiceMode) {
      setVoiceMode(false);
      speech.cancel();
    } else {
      setVoiceMode(true);
      if (activeStep) speech.speak(activeStep.text, { language });
    }
  }, [voiceMode, activeStep, speech, language]);

  return (
    <div className="flex flex-col gap-4">
      {/* Summary bar */}
      <div className="flex items-center justify-between rounded-2xl px-5 py-4"
        style={{ background: '#0d3d3a', border: '1px solid rgba(20,184,166,0.3)' }}>
        <div className="flex items-center gap-5">
          <div className="flex flex-col items-center">
            <span className="text-2xl font-bold leading-none" style={{ color: '#e2e8f0' }}>
              {estimatedMinutes}
            </span>
            <span className="text-[11px] font-medium" style={{ color: '#14b8a6' }}>min</span>
          </div>
          <div className="h-8 w-px" style={{ background: 'rgba(20,184,166,0.25)' }} />
          <div className="flex flex-col items-center">
            <span className="text-2xl font-bold leading-none" style={{ color: '#e2e8f0' }}>
              {Math.round(totalDistanceM)}
            </span>
            <span className="text-[11px] font-medium" style={{ color: '#14b8a6' }}>metres</span>
          </div>
        </div>
        {speech.supported && (
          <button
            onClick={toggleVoice}
            className="flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors"
            style={{
              background: voiceMode ? 'rgba(20,184,166,0.25)' : 'rgba(20,184,166,0.15)',
              color: '#14b8a6',
              border: `1px solid ${voiceMode ? 'rgba(20,184,166,0.6)' : 'rgba(20,184,166,0.3)'}`,
            }}
          >
            {voiceMode
              ? <><Pause className="h-4 w-4" /> Stop</>
              : <><Volume2 className="h-4 w-4" /> Listen</>
            }
          </button>
        )}
      </div>

      {/* Step list */}
      <ol className="relative flex flex-col gap-0">
        {steps.map((s, i) => {
          const isStart  = s.type === 'start';
          const isArrive = s.type === 'arrive';
          const isLift   = s.type === 'lift' || s.type === 'stairs';
          const isLast   = i === steps.length - 1;

          const isCompleted = i <= completedStepIndex;
          const isActive    = !isCompleted && i === completedStepIndex + 1;
          const canTick     = isActive && !isStart && !isArrive;

          const iconBg    = isCompleted ? 'rgba(20,184,166,0.15)'
                          : isStart  ? 'rgba(20,184,166,0.15)'
                          : isArrive ? 'rgba(59,130,246,0.15)'
                          : isLift   ? 'rgba(245,158,11,0.12)'
                          : D.subtle;
          const iconBorder = isCompleted ? 'rgba(20,184,166,0.4)'
                           : isStart  ? 'rgba(20,184,166,0.5)'
                           : isArrive ? 'rgba(59,130,246,0.5)'
                           : isLift   ? 'rgba(245,158,11,0.4)'
                           : D.border;
          const iconColor  = isCompleted ? '#14b8a6'
                           : isStart  ? '#14b8a6'
                           : isArrive ? '#60a5fa'
                           : isLift   ? '#f59e0b'
                           : '#94a3b8';

          const cardBg     = isCompleted ? 'rgba(20,184,166,0.04)'
                           : isStart  ? 'rgba(20,184,166,0.06)'
                           : isArrive ? 'rgba(59,130,246,0.06)'
                           : isLift   ? 'rgba(245,158,11,0.05)'
                           : D.surface;
          const cardBorder = isCompleted ? 'rgba(20,184,166,0.12)'
                           : isStart  ? 'rgba(20,184,166,0.2)'
                           : isArrive ? 'rgba(59,130,246,0.2)'
                           : isLift   ? 'rgba(245,158,11,0.2)'
                           : D.border;

          return (
            <li key={`${s.index}-${i}`} className="relative flex gap-4 pb-0">
              {/* Timeline connector — teal when completed, default otherwise */}
              {!isLast && (
                <div className="absolute left-[22px] top-[52px] w-0.5"
                  style={{
                    height: 'calc(100% - 20px)',
                    background: isCompleted ? 'rgba(20,184,166,0.35)' : D.border,
                    transition: 'background 0.4s',
                  }} />
              )}

              {/* Icon circle — checkmark when completed */}
              <div className="relative z-10 mt-3 shrink-0">
                <div className="flex h-11 w-11 items-center justify-center rounded-full border-2"
                  style={{ background: iconBg, borderColor: iconBorder, color: iconColor, transition: 'all 0.3s' }}>
                  {isCompleted
                    ? <Check className="h-5 w-5" />
                    : <StepIcon direction={s.direction} type={s.type} />}
                </div>
              </div>

              {/* Content card */}
              <div
                className="mb-3 flex-1 rounded-2xl px-4 py-3.5 flex items-center gap-3"
                style={{
                  background: cardBg,
                  border: `1px solid ${cardBorder}`,
                  opacity: isCompleted ? 0.55 : 1,
                  transition: 'opacity 0.4s, background 0.3s, border-color 0.3s',
                }}
              >
                <div className="min-w-0 flex-1">
                  <p
                    className={cn('leading-snug font-medium', isArrive ? 'text-lg font-bold' : 'text-base')}
                    style={{
                      color: isCompleted ? D.muted : isArrive ? '#93c5fd' : D.text,
                      textDecoration: isCompleted ? 'line-through' : 'none',
                      transition: 'color 0.3s',
                    }}
                  >
                    {s.text}
                  </p>

                  {!isCompleted && ((s.distanceM != null && s.distanceM > 0) || s.landmark) && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {s.distanceM != null && s.distanceM > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                          style={{ background: 'rgba(100,116,139,0.15)', color: D.muted }}>
                          <Footprints className="h-3 w-3" />
                          {Math.round(s.distanceM)} m
                        </span>
                      )}
                      {s.landmark && (
                        <span className="text-xs" style={{ color: '#475569' }}>
                          past {s.landmark}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Tick button — only on the current active step */}
                {canTick && (
                  <button
                    onClick={() => onCompleteStep?.(i)}
                    className="shrink-0 flex h-9 w-9 items-center justify-center rounded-full border-2 transition-all hover:scale-110 active:scale-95"
                    style={{ background: 'rgba(20,184,166,0.15)', borderColor: '#14b8a6', color: '#14b8a6' }}
                    aria-label="Mark step as done"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {/* Arrived callout */}
      {steps.at(-1)?.type === 'arrive' && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border py-4 text-sm font-semibold"
          style={{ background: 'rgba(34,197,94,0.08)', borderColor: 'rgba(34,197,94,0.3)', color: '#4ade80' }}>
          <MapPin className="h-5 w-5" />
          You have arrived!
        </div>
      )}
    </div>
  );
}
