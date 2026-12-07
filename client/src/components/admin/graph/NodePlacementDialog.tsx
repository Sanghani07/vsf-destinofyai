import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import type { LocationType } from '@destinofy/shared';
import { pickerTypes, placeTypeInfo, useIsEventWorkspace } from '@/lib/placeTypes';

interface Props {
  open: boolean;
  onConfirm: (name: string, type: LocationType) => void;
  onCancel: () => void;
}

export function NodePlacementDialog({ open, onConfirm, onCancel }: Props) {
  const isEvent           = useIsEventWorkspace();
  const types             = pickerTypes(isEvent);
  const defaultType       = types[0]!.value;
  const [name, setName]   = useState('');
  const [type, setType]   = useState<LocationType>(defaultType);
  const inputRef          = useRef<HTMLInputElement>(null);

  // Reset and auto-focus every time the dialog opens
  useEffect(() => {
    if (open) {
      setName('');
      setType(defaultType);
      // Let the dialog animate in before focusing
      setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [open, defaultType]);

  const confirm = () => {
    const trimmed = name.trim();
    if (!trimmed && type !== 'Junction') return;
    onConfirm(trimmed || 'Junction', type);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Name this location</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          {/* Type selector first — changes the name placeholder */}
          <div className="space-y-1.5">
            <Label>Type</Label>
            <Select value={type} onValueChange={(v) => setType(v as LocationType)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {types.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    <span
                      className="mr-2 inline-block h-2.5 w-2.5 rounded-full align-middle"
                      style={{ backgroundColor: t.color }}
                      aria-hidden
                    />
                    <span className="font-medium">{t.label}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{t.hint}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>
              Name
              {type === 'Junction' && (
                <span className="ml-2 text-[11px] text-muted-foreground">(optional for junctions)</span>
              )}
            </Label>
            <Input
              ref={inputRef}
              placeholder={placeTypeInfo(type).placeholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter')  { e.preventDefault(); confirm(); }
                if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
              }}
            />
          </div>

          <div className="flex gap-2 pt-1">
            <Button
              className="flex-1"
              onClick={confirm}
              disabled={!name.trim() && type !== 'Junction'}
            >
              Place node
            </Button>
            <Button variant="outline" onClick={onCancel}>Cancel</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
