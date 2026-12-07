import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { VisitorApp } from './VisitorApp';
import { ThemeProvider } from './components/providers/ThemeProvider';
import './index.css';
import { registerAppServiceWorker } from './components/app/InstallApp';

// Installable app (PWA): works offline for the app shell, icon on the home screen.
registerAppServiceWorker();

// Entry of the visitor website — a separate site from the admin one, with no
// login and no admin pages in it (see VisitorApp).
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 } },
});

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('#root element missing');

createRoot(rootEl).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <VisitorApp />
          <Toaster richColors position="top-center" />
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
