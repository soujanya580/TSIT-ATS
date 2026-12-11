import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ConvexClientWrapper } from './lib/convexClient';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ConvexClientWrapper>
    <App />
  </ConvexClientWrapper>
);
