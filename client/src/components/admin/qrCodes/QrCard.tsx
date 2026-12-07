import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, ScanLine, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import type { QrCodeRecord } from '@/lib/api/qrCodes';

interface Props {
  qr: QrCodeRecord;
  locationName?: string;
  floorName?: string;
  onDelete: () => void;
  isDeleting?: boolean;
}

function buildScanUrl(code: string): string {
  if (typeof window === 'undefined') return `/s/${code}`;
  return `${window.location.origin}/s/${code}`;
}

export function QrCard({ qr, locationName, floorName, onDelete, isDeleting }: Props) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const scanUrl = buildScanUrl(qr.code);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(scanUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 320,
      color: { dark: '#0c2c33', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [scanUrl]);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(scanUrl);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy — long-press the URL instead');
    }
  };

  const onDownload = () => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `destinofy-qr-${qr.code}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const label = qr.label || locationName || 'QR code';

  return (
    <Card className="overflow-hidden">
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-center rounded-xl bg-secondary/40 p-4">
          {dataUrl ? (
            <img
              src={dataUrl}
              alt={`QR for ${label}`}
              className="h-40 w-40 object-contain"
              draggable={false}
            />
          ) : (
            <Skeleton className="h-40 w-40" />
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{label}</p>
              {locationName && qr.label && qr.label !== locationName && (
                <p className="truncate text-xs text-muted-foreground">at {locationName}</p>
              )}
              {floorName && (
                <p className="text-[11px] text-muted-foreground">{floorName}</p>
              )}
            </div>
            <Badge variant="outline">
              <ScanLine className="h-3 w-3" />
              {qr.scanCount}
            </Badge>
          </div>
          <p className="mt-2 truncate font-mono text-[11px] text-muted-foreground" title={scanUrl}>
            {scanUrl}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={onCopy} className="flex-1">
            <Copy className="h-3.5 w-3.5" />
            Copy
          </Button>
          <Button size="sm" variant="outline" onClick={onDownload} disabled={!dataUrl} className="flex-1">
            <Download className="h-3.5 w-3.5" />
            Download
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={onDelete}
            disabled={isDeleting}
            aria-label={`Delete QR for ${label}`}
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
