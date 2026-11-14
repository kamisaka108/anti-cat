using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32;

internal static class HostLinkWatcher {
    const string WatchMutexName = "Local\\StarSuiteSourceHostWatcher";
    const string StopEventName = "Local\\StarSuiteSourceHostWatcherStop";
    const string RunSubKey = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const string RunValueName = "AntigravityStarSuiteWatcher";
    const string WidgetEntryRel = "Antigravity-Cat-Widget\\src\\main\\index.cjs";
    const string SkinEntryRel = "Antigravity-Dream-Skin\\src\\main\\index.cjs";
    const string NativeHostRel = "Antigravity-Cat-Widget\\src\\native\\ForegroundHost.exe";

    [StructLayout(LayoutKind.Sequential)]
    struct UNICODE_STRING {
        public ushort Length;
        public ushort MaximumLength;
        public IntPtr Buffer;
    }

    [DllImport("ntdll.dll")]
    static extern int NtQueryInformationProcess(
        IntPtr processHandle,
        int processInformationClass,
        IntPtr processInformation,
        int processInformationLength,
        out int returnLength
    );

    internal sealed class WatcherStateMachine {
        public bool ActiveSession { get; private set; }
        public int MissCount { get; private set; }
        readonly int missThreshold;

        public WatcherStateMachine(int missThreshold) {
            this.missThreshold = Math.Max(1, missThreshold);
        }

        // Returns "launch", "teardown", or null.
        public string Step(bool hostRunning) {
            if (hostRunning) {
                MissCount = 0;
                if (!ActiveSession) {
                    ActiveSession = true;
                    return "launch";
                }
                return null;
            }
            if (!ActiveSession) {
                MissCount = 0;
                return null;
            }
            MissCount++;
            if (MissCount >= missThreshold) {
                ActiveSession = false;
                MissCount = 0;
                return "teardown";
            }
            return null;
        }
    }

    static string GetCommandLine(Process p) {
        try {
            int size = 0;
            NtQueryInformationProcess(p.Handle, 60, IntPtr.Zero, 0, out size);
            if (size <= 0) return null;
            IntPtr buf = Marshal.AllocHGlobal(size);
            try {
                int status = NtQueryInformationProcess(p.Handle, 60, buf, size, out size);
                if (status != 0) return null;
                UNICODE_STRING us = (UNICODE_STRING)Marshal.PtrToStructure(buf, typeof(UNICODE_STRING));
                if (us.Buffer == IntPtr.Zero || us.Length == 0) return "";
                return Marshal.PtrToStringUni(us.Buffer, us.Length / 2);
            } finally {
                Marshal.FreeHGlobal(buf);
            }
        } catch {
            return null;
        }
    }

    static bool HasCliToken(string cmdLine, string token) {
        if (string.IsNullOrEmpty(cmdLine)) return false;
        return Regex.IsMatch(cmdLine, "(?:^|\\s)" + Regex.Escape(token) + "(?:=|\\s|$)", RegexOptions.IgnoreCase);
    }

    internal static bool IsMainHostCommandLine(string cmdLine) {
        if (cmdLine == null) return false;
        if (Regex.IsMatch(cmdLine, "(?:^|\\s)--type=", RegexOptions.IgnoreCase)) return false;
        string[] ignoredFlags = new[] {
            "--import",
            "--ms-enable-electron-run-as-node",
            "--version",
            "-v",
            "--help",
            "-h",
            "--list-extensions",
            "--install-extension",
            "--uninstall-extension",
            "--locate-shell-integration-path",
            "--status"
        };
        for (int i = 0; i < ignoredFlags.Length; i++) {
            if (HasCliToken(cmdLine, ignoredFlags[i])) return false;
        }
        return true;
    }

    static bool IsDevToolsPortAlive() {
        try {
            string portFile = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "Antigravity\\DevToolsActivePort"
            );
            if (!File.Exists(portFile)) return false;
            string[] lines = File.ReadAllLines(portFile);
            if (lines.Length == 0) return false;
            int port;
            if (!int.TryParse(lines[0].Trim(), out port) || port < 1 || port > 65535) return false;
            using (TcpClient tcp = new TcpClient()) {
                IAsyncResult ar = tcp.BeginConnect("127.0.0.1", port, null, null);
                if (!ar.AsyncWaitHandle.WaitOne(250)) return false;
                tcp.EndConnect(ar);
                return true;
            }
        } catch {
            return false;
        }
    }

    static bool IsHostGuiRunning() {
        int currentSession = Process.GetCurrentProcess().SessionId;
        Process[] procs = Process.GetProcessesByName("Antigravity");
        bool sawUnreadableProcess = false;
        try {
            for (int i = 0; i < procs.Length; i++) {
                Process p = procs[i];
                try {
                    if (p.SessionId != currentSession) continue;
                    string cmd = GetCommandLine(p);
                    if (cmd == null) {
                        sawUnreadableProcess = true;
                        if (p.MainWindowHandle != IntPtr.Zero) return true;
                        continue;
                    }
                    if (IsMainHostCommandLine(cmd)) return true;
                } catch {
                    sawUnreadableProcess = true;
                }
            }
        } finally {
            for (int i = 0; i < procs.Length; i++) procs[i].Dispose();
        }
        if (sawUnreadableProcess && IsDevToolsPortAlive()) return true;
        return false;
    }

    static bool IsValidRepoRoot(string dir) {
        if (string.IsNullOrEmpty(dir)) return false;
        return File.Exists(Path.Combine(dir, WidgetEntryRel)) &&
               File.Exists(Path.Combine(dir, SkinEntryRel));
    }

    static string ResolveRepoRoot(string[] args) {
        if (args != null) {
            for (int i = 0; i < args.Length; i++) {
                if (args[i].StartsWith("--root=", StringComparison.OrdinalIgnoreCase)) {
                    string candidate = Path.GetFullPath(args[i].Substring(7));
                    if (IsValidRepoRoot(candidate)) return candidate;
                    throw new InvalidOperationException("Invalid --root repository path: " + candidate);
                }
            }
        }
        string baseDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
        string[] candidates = new[] {
            baseDir,
            Path.GetFullPath(Path.Combine(baseDir, "..")),
            Path.GetFullPath(Path.Combine(baseDir, "..\\.."))
        };
        for (int i = 0; i < candidates.Length; i++) {
            if (IsValidRepoRoot(candidates[i])) return candidates[i];
        }
        throw new InvalidOperationException("Cannot locate Antigravity-Cat-Widget and Antigravity-Dream-Skin under: " + baseDir);
    }

    static string ResolveElectron(string root) {
        string[] candidates = new[] {
            Path.Combine(root, "runtime\\electron-45.1.0\\electron.exe"),
            Path.Combine(root, "node_modules\\electron\\dist\\electron.exe")
        };
        for (int i = 0; i < candidates.Length; i++) {
            if (File.Exists(candidates[i])) return candidates[i];
        }
        throw new FileNotFoundException("Cannot locate electron.exe under repository: " + root);
    }

    static string DefaultWidgetDataDir() {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".antigravity-cat-widget");
    }

    static string DefaultSkinDataDir() {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".antigravity-dream-skin");
    }

    static bool ContainsPathToken(string cmdLine, string path) {
        if (string.IsNullOrEmpty(cmdLine) || string.IsNullOrEmpty(path)) return false;
        string normCmd = cmdLine.Replace('/', '\\');
        string normPath = path.Replace('/', '\\');
        return normCmd.IndexOf(normPath, StringComparison.OrdinalIgnoreCase) >= 0;
    }

    static List<int> FindRepoProcessIds(string root, string subEntryRelOrNull) {
        List<int> result = new List<int>();
        int currentSession = Process.GetCurrentProcess().SessionId;
        string widgetEntry = Path.Combine(root, WidgetEntryRel);
        string skinEntry = Path.Combine(root, SkinEntryRel);
        string nativeHost = Path.Combine(root, NativeHostRel);
        string widgetRuntime = Path.Combine(DefaultWidgetDataDir(), "runtime");
        string skinRuntime = Path.Combine(DefaultSkinDataDir(), "runtime");

        foreach (string procName in new[] { "electron", "ForegroundHost" }) {
            Process[] procs = Process.GetProcessesByName(procName);
            try {
                for (int i = 0; i < procs.Length; i++) {
                    Process p = procs[i];
                    try {
                        if (p.SessionId != currentSession) continue;
                        string cmd = GetCommandLine(p);
                        if (string.IsNullOrEmpty(cmd)) continue;
                        if (subEntryRelOrNull != null) {
                            if (ContainsPathToken(cmd, Path.Combine(root, subEntryRelOrNull))) {
                                result.Add(p.Id);
                            }
                        } else {
                            if (ContainsPathToken(cmd, widgetEntry) ||
                                ContainsPathToken(cmd, skinEntry) ||
                                ContainsPathToken(cmd, nativeHost) ||
                                ContainsPathToken(cmd, widgetRuntime) ||
                                ContainsPathToken(cmd, skinRuntime)) {
                                result.Add(p.Id);
                            }
                        }
                    } catch { }
                }
            } finally {
                for (int i = 0; i < procs.Length; i++) procs[i].Dispose();
            }
        }
        return result;
    }

    static void SpawnElectron(string root, string electronExe, string entryRel, string arguments) {
        string entryPath = Path.Combine(root, entryRel);
        ProcessStartInfo info = new ProcessStartInfo(
            electronExe,
            "\"" + entryPath + "\" " + arguments
        );
        info.WorkingDirectory = root;
        info.UseShellExecute = false;
        info.CreateNoWindow = true;
        info.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        Process p = Process.Start(info);
        if (p != null) p.Dispose();
    }

    static void LaunchSuite(string root, string electronExe) {
        if (FindRepoProcessIds(root, WidgetEntryRel).Count == 0) {
            try { SpawnElectron(root, electronExe, WidgetEntryRel, "--background"); } catch { }
        }
        if (FindRepoProcessIds(root, SkinEntryRel).Count == 0) {
            try { SpawnElectron(root, electronExe, SkinEntryRel, "--background --enable"); } catch { }
        }
    }

    internal static void CleanDataCaches(string dataDir) {
        if (string.IsNullOrEmpty(dataDir) || !Directory.Exists(dataDir)) return;
        string runtimeDir = Path.Combine(dataDir, "runtime");
        if (Directory.Exists(runtimeDir)) {
            for (int attempt = 0; attempt < 6; attempt++) {
                try {
                    Directory.Delete(runtimeDir, true);
                    break;
                } catch {
                    Thread.Sleep(200);
                }
            }
        }
        foreach (string logName in new[] { "startup.log", "recovery.log" }) {
            string logFile = Path.Combine(dataDir, logName);
            if (File.Exists(logFile)) {
                try { File.Delete(logFile); } catch { }
            }
        }
    }

    static void QuitAndCleanCaches(string root, string electronExe, string widgetDataDir, string skinDataDir) {
        bool widgetRunning = FindRepoProcessIds(root, WidgetEntryRel).Count > 0;
        bool skinRunning = FindRepoProcessIds(root, SkinEntryRel).Count > 0;
        if (widgetRunning) {
            try { SpawnElectron(root, electronExe, WidgetEntryRel, "--quit"); } catch { }
        }
        if (skinRunning) {
            try { SpawnElectron(root, electronExe, SkinEntryRel, "--quit"); } catch { }
        }

        if (widgetRunning || skinRunning || FindRepoProcessIds(root, null).Count > 0) {
            Stopwatch sw = Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < 5000) {
                if (FindRepoProcessIds(root, null).Count == 0) break;
                Thread.Sleep(150);
            }
            List<int> leftover = FindRepoProcessIds(root, null);
            for (int i = 0; i < leftover.Count; i++) {
                try {
                    using (Process p = Process.GetProcessById(leftover[i])) {
                        p.Kill();
                    }
                } catch { }
            }
            Stopwatch drain = Stopwatch.StartNew();
            while (drain.ElapsedMilliseconds < 1500) {
                if (FindRepoProcessIds(root, null).Count == 0) break;
                Thread.Sleep(100);
            }
        }

        CleanDataCaches(widgetDataDir);
        CleanDataCaches(skinDataDir);
    }

    static void RunWatch(string root) {
        string electronExe = ResolveElectron(root);
        string widgetDir = DefaultWidgetDataDir();
        string skinDir = DefaultSkinDataDir();
        bool created;
        using (Mutex mutex = new Mutex(true, WatchMutexName, out created)) {
            if (!created) {
                try {
                    if (!mutex.WaitOne(1000)) return;
                } catch (AbandonedMutexException) { }
            }
            using (EventWaitHandle stopEvent = new EventWaitHandle(false, EventResetMode.ManualReset, StopEventName)) {
                stopEvent.Reset();
                WatcherStateMachine sm = new WatcherStateMachine(2);
                while (true) {
                    bool hostRunning = IsHostGuiRunning();
                    string action = sm.Step(hostRunning);
                    if (action == "launch") {
                        LaunchSuite(root, electronExe);
                    } else if (action == "teardown") {
                        QuitAndCleanCaches(root, electronExe, widgetDir, skinDir);
                    }
                    if (stopEvent.WaitOne(1500)) break;
                }
            }
        }
    }

    static void StopWatcher() {
        try {
            using (EventWaitHandle stopEvent = EventWaitHandle.OpenExisting(StopEventName)) {
                stopEvent.Set();
            }
        } catch (WaitHandleCannotBeOpenedException) {
            return;
        }
        bool acquired = false;
        using (Mutex mutex = new Mutex(false, WatchMutexName)) {
            try {
                acquired = mutex.WaitOne(4000);
            } catch (AbandonedMutexException) {
                acquired = true;
            } finally {
                if (acquired) {
                    try { mutex.ReleaseMutex(); } catch { }
                }
            }
        }
    }

    static void SetAutoStart(string exePath, bool enable, string keyPath, string valueName) {
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(keyPath)) {
            if (enable) key.SetValue(valueName, "\"" + exePath + "\"");
            else key.DeleteValue(valueName, false);
        }
    }

    static void RunSelfTest() {
        // 1. Host command-line classification
        if (!IsMainHostCommandLine("\"C:\\Apps\\Antigravity\\Antigravity.exe\"") ||
            !IsMainHostCommandLine("\"C:\\Apps\\Antigravity\\Antigravity.exe\" \"C:\\Work\\example-project\"") ||
            IsMainHostCommandLine("\"C:\\Apps\\Antigravity\\Antigravity.exe\" --type=renderer") ||
            IsMainHostCommandLine("\"C:\\Apps\\Antigravity\\Antigravity.exe\" --import file:///worker.js") ||
            IsMainHostCommandLine("\"C:\\Apps\\Antigravity\\Antigravity.exe\" --version") ||
            IsMainHostCommandLine(null)) {
            throw new Exception("IsMainHostCommandLine self-test failed");
        }

        // 2. State machine: stays active on tray minimize, debounces transient misses, tears down on 2nd miss
        WatcherStateMachine sm = new WatcherStateMachine(2);
        if (sm.Step(false) != null) throw new Exception("Idle false should be noop");
        if (sm.Step(true) != "launch") throw new Exception("Host start should trigger launch");
        if (sm.Step(true) != null) throw new Exception("Host minimized/running should keep running");
        if (sm.Step(false) != null) throw new Exception("Single miss must be debounced");
        if (sm.Step(true) != null) throw new Exception("Recovery clears miss count");
        if (sm.Step(false) != null) throw new Exception("First miss after recovery must be debounced");
        if (sm.Step(false) != "teardown") throw new Exception("Second consecutive miss should trigger teardown");
        if (sm.Step(true) != "launch") throw new Exception("Reopening host after full exit must relaunch");

        // 3. Cache cleanup preserves settings.json & usage-v2.json while removing runtime/ and logs
        string tmpDir = Path.Combine(Path.GetTempPath(), "StarSuite-Watcher-Test-" + Guid.NewGuid().ToString("N"));
        try {
            string runtimeCache = Path.Combine(tmpDir, "runtime\\Cache");
            Directory.CreateDirectory(runtimeCache);
            File.WriteAllText(Path.Combine(runtimeCache, "data_0"), "cached-bytes");
            File.WriteAllText(Path.Combine(tmpDir, "startup.log"), "log");
            File.WriteAllText(Path.Combine(tmpDir, "recovery.log"), "recovery");
            string settingsFile = Path.Combine(tmpDir, "settings.json");
            string usageFile = Path.Combine(tmpDir, "usage-v2.json");
            File.WriteAllText(settingsFile, "{\"scale\":220}");
            File.WriteAllText(usageFile, "{\"records\":[]}");

            CleanDataCaches(tmpDir);

            if (Directory.Exists(Path.Combine(tmpDir, "runtime")) ||
                File.Exists(Path.Combine(tmpDir, "startup.log")) ||
                File.Exists(Path.Combine(tmpDir, "recovery.log"))) {
                throw new Exception("Cache/log files were not removed");
            }
            if (!File.Exists(settingsFile) || !File.Exists(usageFile)) {
                throw new Exception("User settings or usage ledger was deleted during cleanup");
            }
        } finally {
            if (Directory.Exists(tmpDir)) Directory.Delete(tmpDir, true);
        }

        // 4. Autostart registry helper on isolated verification subkey
        string testSubKey = "Software\\AntigravityStarSuite\\Verification-" + Guid.NewGuid().ToString("N");
        try {
            SetAutoStart("C:\\Example\\anti-cat\\tools\\HostLinkWatcher.exe", true, testSubKey, RunValueName);
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(testSubKey)) {
                string actual = key == null ? null : key.GetValue(RunValueName) as string;
                if (actual != "\"C:\\Example\\anti-cat\\tools\\HostLinkWatcher.exe\"") {
                    throw new Exception("Autostart registry write mismatch");
                }
            }
            SetAutoStart("C:\\Example\\anti-cat\\tools\\HostLinkWatcher.exe", false, testSubKey, RunValueName);
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(testSubKey)) {
                if (key != null && key.GetValue(RunValueName) != null) {
                    throw new Exception("Autostart registry cleanup failed");
                }
            }
        } finally {
            Registry.CurrentUser.DeleteSubKeyTree(testSubKey, false);
        }
    }

    [STAThread]
    public static int Main(string[] args) {
        try {
            bool hasSelfTest = Array.Exists(args, delegate(string a) { return a == "--self-test"; });
            bool hasStop = Array.Exists(args, delegate(string a) { return a == "--stop"; });
            bool hasCleanup = Array.Exists(args, delegate(string a) { return a == "--cleanup"; });

            if (hasSelfTest) {
                RunSelfTest();
                return 0;
            }
            if (hasStop) {
                StopWatcher();
                if (!hasCleanup) return 0;
            }
            string root = ResolveRepoRoot(args);
            if (hasCleanup) {
                QuitAndCleanCaches(root, ResolveElectron(root), DefaultWidgetDataDir(), DefaultSkinDataDir());
                return 0;
            }
            if (Array.Exists(args, delegate(string a) { return a == "--install-autostart"; })) {
                SetAutoStart(Process.GetCurrentProcess().MainModule.FileName, true, RunSubKey, RunValueName);
                return 0;
            }
            if (Array.Exists(args, delegate(string a) { return a == "--uninstall-autostart"; })) {
                SetAutoStart("", false, RunSubKey, RunValueName);
                StopWatcher();
                return 0;
            }
            RunWatch(root);
            return 0;
        } catch (Exception ex) {
            try {
                File.AppendAllText(
                    Path.Combine(Path.GetTempPath(), "antigravity-star-suite-watcher.log"),
                    DateTime.Now.ToString("o") + " " + ex.Message + Environment.NewLine
                );
            } catch { }
            return 1;
        }
    }
}
