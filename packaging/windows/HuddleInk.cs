using System;
using System.Runtime.InteropServices;
using System.Threading;

static class HuddleInk {
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int left, top, right, bottom; }

    [StructLayout(LayoutKind.Sequential)]
    struct Point { public int x, y; }

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window, ref Point point);

    static int Main(string[] args) {
        long handle;
        if (args.Length != 1 || !long.TryParse(args[0], out handle) || handle <= 0) return 1;
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        var window = new IntPtr(handle);
        uint owner, current;
        if (GetWindowThreadProcessId(window, out owner) == 0) return 1;
        new Thread(() => { Console.ReadLine(); Environment.Exit(0); }) { IsBackground = true }.Start();
        string previous = null;
        while (GetWindowThreadProcessId(window, out current) != 0 && owner == current) {
            string next = "hidden";
            Rect rect;
            // Chromium captures the client area without the native title bar and resize borders.
            var origin = new Point();
            if (GetForegroundWindow() == window && IsWindowVisible(window) && !IsIconic(window) &&
                GetClientRect(window, out rect) && ClientToScreen(window, ref origin) &&
                rect.right > rect.left && rect.bottom > rect.top)
                next = String.Format("{0} {1} {2} {3}", origin.x, origin.y, rect.right, rect.bottom);
            if (previous != next) {
                Console.WriteLine(next);
                previous = next;
            }
            Thread.Sleep(50);
        }
        return 0;
    }
}
