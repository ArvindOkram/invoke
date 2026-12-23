import { execFile } from 'node:child_process';
import fs from 'node:fs';

const run = (cmd: string, args: string[]) => new Promise<{ code: number; out: string }>(resolve => {
  execFile(cmd, args, { timeout: 10 * 60_000 }, (err, stdout) => {
    resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: stdout.trim() });
  });
});

/** Opens the OS folder picker on this machine. Resolves to null when the user cancels. */
export async function pickFolder(start?: unknown): Promise<{ path: string | null }> {
  const from = typeof start === 'string' && start && fs.existsSync(start) ? start : undefined;

  if (process.platform === 'darwin') {
    // Script text goes in through argv so the start path is never parsed as AppleScript.
    const script = [
      'on run argv',
      'activate',
      'if (count of argv) > 0 then',
      'return POSIX path of (choose folder with prompt "Choose a working folder" default location (POSIX file (item 1 of argv)))',
      'end if',
      'return POSIX path of (choose folder with prompt "Choose a working folder")',
      'end run',
    ];
    const { code, out } = await run('osascript', [...script.flatMap(l => ['-e', l]), ...(from ? [from] : [])]);
    return { path: code === 0 && out ? out.replace(/(.)\/$/, '$1') : null };
  }

  if (process.platform === 'win32') {
    const ps = 'Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; '
      + (from ? `$d.SelectedPath = '${from.replace(/'/g, "''")}'; ` : '')
      + 'if ($d.ShowDialog() -eq "OK") { $d.SelectedPath }';
    const { out } = await run('powershell', ['-NoProfile', '-STA', '-Command', ps]);
    return { path: out || null };
  }

  const { code, out } = await run('zenity', ['--file-selection', '--directory', ...(from ? [`--filename=${from}/`] : [])]);
  return { path: code === 0 && out ? out : null };
}
