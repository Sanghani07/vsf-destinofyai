import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { BrandMark } from '@/components/public/BrandMark';

interface Props {
  venueName?: string;
  currentLocationName?: string;
  dark?: boolean;
}

export function PatientHeader({ venueName, currentLocationName, dark }: Props) {
  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur"
      style={dark
        ? { background: 'rgba(11,18,33,0.95)', borderColor: '#1e2d42' }
        : undefined}
    >
      <div className="container flex h-14 items-center justify-between gap-3">

        {/* Left — brand mark, always visible */}
        <Link to="/" aria-label="DestinofyAI home" className="shrink-0">
          <BrandMark />
        </Link>

        {/* Right — venue + location, capped so it never crushes the logo */}
        {(venueName || currentLocationName) && (
          <div className="flex min-w-0 max-w-[45%] flex-col items-end sm:max-w-[55%]">
            {venueName && (
              <p
                className="w-full truncate text-right text-xs font-semibold leading-snug sm:text-sm"
                style={dark ? { color: '#e2e8f0' } : undefined}
              >
                {venueName}
              </p>
            )}
            {currentLocationName && (
              <p
                className="flex w-full items-center justify-end gap-1 text-[10px] leading-snug sm:text-[11px]"
                style={dark ? { color: '#64748b' } : undefined}
              >
                <MapPin className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{currentLocationName}</span>
              </p>
            )}
          </div>
        )}

      </div>
    </header>
  );
}
