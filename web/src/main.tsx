import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// Ask once for desktop notifications so sessions that need you can reach you.
if ('Notification' in window && Notification.permission === 'default') {
  window.addEventListener('click', () => { void Notification.requestPermission(); }, { once: true });
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
