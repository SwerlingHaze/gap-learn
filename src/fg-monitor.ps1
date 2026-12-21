param([int]$ParentPid = 0)
# 前台窗口监视器：每 800ms 检查一次前台应用，变化时输出一行 JSON。
# 只读取进程名与是否全屏，不读取窗口标题，不记录任何内容。
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class GLWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr hMon, ref MONITORINFO mi);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);
  public static string ClassOf(IntPtr h) { var sb = new StringBuilder(256); GetClassName(h, sb, 256); return sb.ToString(); }
  public static bool IsFullscreen(IntPtr h) {
    if (h == IntPtr.Zero) return false;
    string c = ClassOf(h);
    if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd") return false;
    RECT r; if (!GetWindowRect(h, out r)) return false;
    IntPtr m = MonitorFromWindow(h, 2);
    MONITORINFO mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
    if (!GetMonitorInfo(m, ref mi)) return false;
    return r.Left <= mi.rcMonitor.Left && r.Top <= mi.rcMonitor.Top && r.Right >= mi.rcMonitor.Right && r.Bottom >= mi.rcMonitor.Bottom;
  }
}
"@

$names = @{}
$last = ''
$tick = 0
while ($true) {
  $h = [GLWin]::GetForegroundWindow()
  $procId = [uint32]0
  [void][GLWin]::GetWindowThreadProcessId($h, [ref]$procId)
  if (-not $names.ContainsKey($procId)) {
    $p = Get-Process -Id $procId
    $n = if ($p) { ($p.ProcessName + '.exe').ToLower() } else { 'unknown' }
    if ($names.Count -gt 500) { $names.Clear() }
    $names[$procId] = $n
  }
  $proc = $names[$procId]
  $fs = [GLWin]::IsFullscreen($h)
  $key = "$proc|$fs|$procId"
  if ($key -ne $last) {
    $last = $key
    $obj = @{ proc = $proc; pid = $procId; fullscreen = $fs }
    [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  }
  $tick++
  if ($ParentPid -gt 0 -and ($tick % 6) -eq 0) {
    if (-not (Get-Process -Id $ParentPid)) { exit }
  }
  Start-Sleep -Milliseconds 800
}
