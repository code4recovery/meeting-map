import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Welcome } from './components/Welcome';
import { lang, msg } from './lib/i18n';
import './styles.css';

document.documentElement.lang = lang;
document.title = msg.title;
document.querySelector('meta[name=description]')?.setAttribute('content', msg.description);

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 10 * 60_000, gcTime: 30 * 60_000, refetchOnWindowFocus: false, retry: 2 } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <Welcome>
        <App />
      </Welcome>
    </QueryClientProvider>
  </StrictMode>,
);
