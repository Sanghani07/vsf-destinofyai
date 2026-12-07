import { useState } from 'react';
import { MapPin, Navigation, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export interface LocationItem {
  id: string;
  name: string;
  type?: string;
  x?: number;
  y?: number;
  floorId?: string;
}

interface ManualLocationModalProps {
  open: boolean;
  onClose: () => void;
  destinations: LocationItem[];
  onSelect: (loc: LocationItem) => void;
}

export function ManualLocationModal({
  open,
  onClose,
  destinations,
  onSelect,
}: ManualLocationModalProps) {
  const [filter, setFilter] = useState('');

  const filtered = destinations.filter((d) =>
    d.name.toLowerCase().includes(filter.toLowerCase().trim())
  );

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md bg-[#0b1221] border-[#1e2d42] text-slate-100 p-0 overflow-hidden">
        <DialogHeader className="p-4 border-b border-[#1e2d42] flex flex-row items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#14b8a6]/20 text-[#14b8a6]">
              <MapPin className="h-4 w-4" />
            </span>
            <DialogTitle className="text-base font-bold text-slate-100">
              Select Your Current Room
            </DialogTitle>
          </div>
        </DialogHeader>

        <div className="p-4 space-y-3">
          <p className="text-xs text-slate-400">
            Indoor positioning signal is unavailable or permissions are restricted. Select your current room or entrance below:
          </p>

          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search room, doctor, entrance..."
              className="pl-9 bg-[#0f1a2e] border-[#1e2d42] text-slate-100 placeholder:text-slate-500 focus-visible:ring-[#14b8a6]"
            />
          </div>

          <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
            {filtered.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No matching locations found.</p>
            ) : (
              filtered.map((loc) => (
                <button
                  key={loc.id}
                  onClick={() => {
                    onSelect(loc);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between p-2.5 rounded-xl bg-[#0f1a2e] hover:bg-[#1e2d42] border border-transparent hover:border-[#14b8a6]/30 text-left transition-all group"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800 text-slate-300 group-hover:bg-[#14b8a6] group-hover:text-white transition-colors">
                      <Navigation className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-slate-200 group-hover:text-white">{loc.name}</p>
                      {loc.type && <p className="text-[10px] text-slate-400">{loc.type}</p>}
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[#14b8a6] opacity-0 group-hover:opacity-100 transition-opacity">
                    Set Start
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
