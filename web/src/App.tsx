import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, useInvoke } from './api';
import { Logo, Sidebar } from './components/Sidebar';
import { Chat } from './components/Chat';
import { RightPanel, type PanelTab } from './components/RightPanel';
import { NewSessionDialog } from './components/NewSessionDialog';
import { SettingsDialog, type SettingsAdd } from './components/SettingsDialog';
import { Onboarding, useSetup } from './components/Setup';
import { Palette, Shortcuts, type Command } from './components/Palette';
import { AskHost, Icon, MOD, Toaster, toast, useLocalState } from './components/ui';
import type { SessionStatus } from '../../shared/types';

export type Theme = 'system' | 'light' | 'dark';

const fromHash = () => location.hash.match(/^#\/s\/([\w-]+)/)?.[1];
const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

export function App() {
  const state = useInvoke();
  const [selected, setSelected] = useState<string | undefined>(fromHash());
  const [showNew, setShowNew] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsAdd, setSettingsAdd] = useState<SettingsAdd | undefined>();
  const [showPalette, setShowPalette] = useState(false);
  const [showKeys, setShowKeys] = useState(false);
  const setup = useSetup();
  // Decided once, when the server answers: first run (no key) shows setup until the user starts or skips.
  const [showSetup, setShowSetup] = useState<boolean | undefined>();
  useEffect(() => { if (setup.status && showSetup === undefined) setShowSetup(!setup.status.hasKey && !setup.status.mock); }, [setup.status, showSetup]);
  const [panelOpen, setPanelOpen] = useLocalState('invoke.panelOpen', true);
  // On a narrow window the panel is a drawer over the chat, so it starts closed.
  useEffect(() => { if (window.matchMedia('(max-width: 1100px)').matches) setPanelOpen(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [sidebarOpen, setSidebarOpen] = useLocalState('invoke.sidebarOpen', true);
  const [panelWidth, setPanelWidth] = useLocalState('invoke.panelWidth', 360);
  const [sidebarWidth, setSidebarWidth] = useLocalState('invoke.sidebarWidth', 272);
  const [theme, setTheme] = useLocalState<Theme>('invoke.theme', 'system');
  const [mobileNav, setMobileNav] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('setup');
  const [openDoc, setOpenDoc] = useState<string | undefined>();

  const visible = useMemo(() => state.order.map(id => state.sessions[id]).filter(Boolean), [state.order, state.sessions]);
  const active = useMemo(() => visible.filter(s => !s.archived), [visible]);
  const current = selected ? state.sessions[selected] : undefined;

  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Keep selection valid and in the URL.
  useEffect(() => {
    if (!state.loaded) return;
    if (!current && active.length) setSelected(active[0].id);
  }, [state.loaded, current, active]);
  useEffect(() => {
    if (selected) history.replaceState(null, '', `#/s/${selected}`);
    setOpenDoc(undefined);
    setMobileNav(false);
  }, [selected]);
  useEffect(() => {
    const onHash = () => { const h = fromHash(); if (h) setSelected(h); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Desktop notifications when a session needs you or finishes while you're looking elsewhere.
  const prevStatus = useRef<Record<string, SessionStatus>>({});
  useEffect(() => {
    for (const s of active) {
      const before = prevStatus.current[s.id];
      if (before && before !== s.status && (s.status === 'needs_you' || s.status === 'done' || s.status === 'error')) {
        const away = document.hidden || s.id !== selected;
        if (away && 'Notification' in window && Notification.permission === 'granted') {
          const body = s.status === 'needs_you' ? `Needs your approval: ${s.approvals[0]?.summary ?? ''}` : s.status === 'done' ? 'Finished' : `Error: ${s.error ?? ''}`;
          const n = new Notification(`Invoke · ${s.name}`, { body, tag: s.id });
          n.onclick = () => { window.focus(); setSelected(s.id); };
        } else if (away && !document.hidden) {
          toast(`${s.name}: ${s.status === 'needs_you' ? 'needs your approval' : s.status === 'done' ? 'finished' : 'stopped with an error'}`, s.status === 'error' ? 'error' : 'info');
        }
      }
      prevStatus.current[s.id] = s.status;
    }
    const waiting = active.filter(s => s.status === 'needs_you').length;
    document.title = waiting ? `(${waiting}) Invoke` : 'Invoke';
  }, [active, selected]);

  const step = useCallback((d: number) => {
    if (!active.length) return;
    const i = active.findIndex(s => s.id === selected);
    setSelected(active[(i + d + active.length) % active.length].id);
  }, [active, selected]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'k') { e.preventDefault(); setShowPalette(v => !v); return; }
      if (document.querySelector('.overlay')) return; // a dialog has the keyboard
      if (mod && /^[1-9]$/.test(e.key)) {
        const s = active[Number(e.key) - 1];
        if (s) { e.preventDefault(); setSelected(s.id); }
      } else if (mod && e.shiftKey && k === 'n') { e.preventDefault(); setShowNew(true); }
      else if (mod && k === 'b') { e.preventDefault(); setSidebarOpen(v => !v); }
      else if (mod && e.key === '\\') { e.preventDefault(); setPanelOpen(v => !v); }
      else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); step(e.key === 'ArrowUp' ? -1 : 1); }
      else if (!mod && !e.altKey && !typing(e.target)) {
        if (k === 'c') { e.preventDefault(); setShowNew(true); }
        else if (e.key === '?') { e.preventDefault(); setShowKeys(true); }
        else if (e.key === '/') { e.preventDefault(); document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus(); }
        else if (k === 'j' || k === 'k') step(k === 'j' ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, step, setSidebarOpen, setPanelOpen]);

  // Drag a column edge to resize it, like VS Code. The chat takes what is left.
  const startResize = (side: 'left' | 'right') => (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX, startW = side === 'left' ? sidebarWidth : panelWidth;
    const move = (ev: PointerEvent) => side === 'left'
      ? setSidebarWidth(Math.max(200, Math.min(480, startW + ev.clientX - startX)))
      : setPanelWidth(Math.max(280, Math.min(720, startW + startX - ev.clientX)));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); };
    document.body.classList.add('resizing');
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const openInReader = (path: string) => { setPanelOpen(true); setPanelTab('docs'); setOpenDoc(path); };

  const commands: Command[] = [
    { id: 'new', label: 'New session', icon: 'plus', hint: 'C', run: () => setShowNew(true) },
    { id: 'settings', label: 'Workspace settings', icon: 'settings', run: () => setShowSettings(true) },
    { id: 'sidebar', label: sidebarOpen ? 'Hide sidebar' : 'Show sidebar', icon: 'panelLeft', hint: `${MOD}B`, run: () => setSidebarOpen(v => !v) },
    { id: 'panel', label: panelOpen ? 'Hide side panel' : 'Show side panel', icon: 'panelRight', hint: `${MOD}\\`, run: () => setPanelOpen(v => !v) },
    ...(current ? [
      { id: 'setup', label: 'Open session setup', icon: 'settings' as const, run: () => { setPanelOpen(true); setPanelTab('setup'); } },
      { id: 'docs', label: 'Open docs', icon: 'file' as const, run: () => { setPanelOpen(true); setPanelTab('docs'); } },
      { id: 'activity', label: 'Open activity log', icon: 'activity' as const, run: () => { setPanelOpen(true); setPanelTab('activity'); } },
      { id: 'fork', label: 'Fork this session', icon: 'fork' as const, run: () => api<{ id: string }>('POST', `/api/sessions/${current.id}/fork`).then(f => setSelected(f.id)).catch(e => toast(String(e.message), 'error')) },
      { id: 'export', label: 'Download transcript (.md)', icon: 'download' as const, run: () => { location.href = `/api/sessions/${current.id}/export?format=md`; } },
      { id: 'archive', label: current.archived ? 'Unarchive this session' : 'Archive this session', icon: 'archive' as const, run: () => api('PATCH', `/api/sessions/${current.id}`, { archived: !current.archived }) },
    ] : []),
    { id: 'light', label: 'Theme: light', icon: 'sun', section: 'Appearance', run: () => setTheme('light') },
    { id: 'dark', label: 'Theme: dark', icon: 'moon', section: 'Appearance', run: () => setTheme('dark') },
    { id: 'system', label: 'Theme: match system', icon: 'monitor', section: 'Appearance', run: () => setTheme('system') },
    { id: 'keys', label: 'Keyboard shortcuts', icon: 'keyboard', hint: '?', section: 'Help', run: () => setShowKeys(true) },
  ];

  if (!state.loaded) {
    return (
      <div className="boot">
        <Logo size={44} />
        <div className="boot-text"><span className="spinner" />{state.connected ? 'Loading sessions…' : 'Connecting to the Invoke server…'}</div>
      </div>
    );
  }

  if (showSetup && setup.status) {
    return <><Onboarding status={setup.status} onChange={setup.setStatus} onSkip={() => setShowSetup(false)}
      onStart={() => { setShowSetup(false); setShowNew(true); }} /><AskHost /><Toaster /></>;
  }

  const showPanel = !!(current && panelOpen && state.workspace);
  return (
    <div className={`app ${sidebarOpen ? '' : 'no-sidebar'} ${showPanel ? 'with-panel' : ''} ${mobileNav ? 'mobile-nav' : ''}`} data-kit={current?.kitId}
      style={{ '--panel-w': `${panelWidth}px`, '--sb-w': `${sidebarWidth}px` } as React.CSSProperties}>
      <Sidebar
        sessions={visible}
        selected={selected}
        onSelect={setSelected}
        onNew={() => setShowNew(true)}
        onSettings={() => setShowSettings(true)}
        onPalette={() => setShowPalette(true)}
        onCollapse={() => { setSidebarOpen(false); setMobileNav(false); }}
        onShortcuts={() => setShowKeys(true)}
        theme={theme}
        onTheme={setTheme}
        mock={state.mock}
        connected={state.connected}
      />
      <div className="resizer resizer-left" onPointerDown={startResize('left')} onDoubleClick={() => setSidebarWidth(272)} title="Drag to resize · double-click to reset" />
      <div className="scrim" onClick={() => { setMobileNav(false); setPanelOpen(false); }} />
      <main className="main">
        {current ? (
          <Chat
            key={current.id}
            session={current}
            sessions={visible}
            models={state.models}
            workspace={state.workspace}
            onOpenDoc={openInReader}
            panelOpen={panelOpen}
            onTogglePanel={() => setPanelOpen(o => !o)}
            sidebarOpen={sidebarOpen}
            onShowSidebar={() => { setSidebarOpen(true); setMobileNav(true); }}
            onSelect={setSelected}
          />
        ) : (
          <div className="welcome">
            {!sidebarOpen && <button className="icon-btn welcome-nav" onClick={() => setSidebarOpen(true)} aria-label="Show sidebar"><Icon name="panelLeft" /></button>}
            <Logo size={56} />
            <h1>Run Claude sessions side by side</h1>
            <p>Each session works in its own folder with its own kit of skills, agents and guards. You approve anything risky.</p>
            <div className="welcome-actions">
              <button className="primary lg" onClick={() => setShowNew(true)}><Icon name="plus" />Start a session</button>
              <button className="lg" onClick={() => setShowSettings(true)}><Icon name="settings" />Set up the workspace</button>
            </div>
            <p className="welcome-keys"><kbd>C</kbd> new session · <kbd>{MOD}</kbd><kbd>K</kbd> commands · <kbd>?</kbd> shortcuts</p>
          </div>
        )}
      </main>
      {showPanel && (
        <>
          <div className="resizer" onPointerDown={startResize('right')} onDoubleClick={() => setPanelWidth(360)} title="Drag to resize · double-click to reset" />
          <RightPanel
            session={current!}
            sessions={visible}
            workspace={state.workspace!}
            tab={panelTab}
            onTab={setPanelTab}
            openDoc={openDoc}
            onOpenDoc={setOpenDoc}
            docsTick={state.docsTick[current!.id]}
            onClose={() => setPanelOpen(false)}
            onAdd={kind => { setSettingsAdd(kind); setShowSettings(true); }}
          />
        </>
      )}
      {showNew && state.workspace && (
        <NewSessionDialog
          workspace={state.workspace}
          models={state.models}
          onClose={() => setShowNew(false)}
          onCreated={id => { setShowNew(false); setSelected(id); }}
        />
      )}
      {showSettings && state.workspace && (
        <SettingsDialog workspace={state.workspace} models={state.models} add={settingsAdd} onClose={() => { setShowSettings(false); setSettingsAdd(undefined); }} />
      )}
      {showPalette && <Palette sessions={active} commands={commands} onSelect={setSelected} onClose={() => setShowPalette(false)} />}
      {showKeys && <Shortcuts onClose={() => setShowKeys(false)} />}
      <AskHost />
      <Toaster />
    </div>
  );
}
