import { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Compass, Loader2, ScanLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { BrandMark } from '@/components/public/BrandMark';
import { useResolveQr } from '@/hooks/usePublicNav';
import { extractApiError } from '@/lib/api';

export function ScanPage() {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { data, isLoading, isError, error } = useResolveQr(code);

  useEffect(() => {
    if (data?.eventSlug) {
      // Festival QR: the event home (splash, options over the 3D campus).
      navigate(`/v/${data.code}`, { replace: true });
      return;
    }
    if (data) {
      const searchParams = new URLSearchParams(window.location.search);
      searchParams.set('from', data.locationId);
      searchParams.set('qr', data.code);
      navigate(
        `/n/${data.venueId}?${searchParams.toString()}`,
        { replace: true },
      );
    }
  }, [data, navigate]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b bg-background">
        <div className="container flex h-14 items-center justify-between">
          <Link to="/">
            <BrandMark />
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
            {isLoading && (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
                <div>
                  <p className="text-base font-semibold">Locating you…</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    One moment while we look up this QR code.
                  </p>
                </div>
              </>
            )}

            {isError && (
              <>
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                  <ScanLine className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-base font-semibold">Couldn't read this QR</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {extractApiError(error).message}
                  </p>
                </div>
                <Button asChild variant="outline">
                  <Link to="/">
                    <Compass className="h-4 w-4" />
                    Back to home
                  </Link>
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
