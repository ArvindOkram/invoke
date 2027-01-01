import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Boundary } from './components/ui';
import './styles.css';

// Ask once for desktop notifications so sessions that need you can reach you.
if ('Notification' in window && Notification.permission === 'default') {
  window.addEventListener('click', () => { void Notification.requestPermission(); }, { once: true });
}

const crashed = (
  <div className="crash"><p>Something went wrong showing Invoke. Your sessions are safe on the server.</p><button className="primary" onClick={() => location.reload()}>Reload</button></div>
);
createRoot(document.getElementById('root')!).render(<StrictMode><Boundary fallback={crashed}><App /></Boundary></StrictMode>);
