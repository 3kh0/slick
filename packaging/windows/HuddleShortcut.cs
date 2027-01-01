using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

static class HuddleShortcut {
    [StructLayout(LayoutKind.Sequential)]
    struct Message { public IntPtr window; public uint id; public IntPtr wParam, lParam; public uint time; public int x, y; }

    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll")] static extern int GetMessage(out Message message, IntPtr window, uint first, uint last);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);

    const uint ModAlt = 1, ModControl = 2, ModShift = 4, ModNoRepeat = 0x4000;
    const int KeyShift = 0x10, KeyControl = 0x11, KeyAlt = 0x12;

    static bool Held(int key) { return (GetAsyncKeyState(key) & 0x8000) != 0; }
    static void Report(string phase) {
        Console.WriteLine("{0} {1}", phase, (long)(Stopwatch.GetTimestamp() * 1000.0 / Stopwatch.Frequency));
    }

    static int Main(string[] args) {
        var id = args.Length == 1 ? args[0] : "";
        bool alt = id == "slick_alt_shift_m", space = id == "slick_ctrl_shift_space";
        if (!alt && !space && id != "slick_ctrl_shift_m") return 1;
        int key = space ? 0x20 : 'M', modifier = alt ? KeyAlt : KeyControl;
        // The hotkey belongs to this thread, so it's gone as soon as Slick closes our input or exits.
        new Thread(() => { Console.ReadLine(); Environment.Exit(0); }) { IsBackground = true }.Start();
        if (!RegisterHotKey(IntPtr.Zero, 1, (alt ? ModAlt : ModControl) | ModShift | ModNoRepeat, (uint)key)) return 1;
        Console.WriteLine("ready");
        Message message;
        while (GetMessage(out message, IntPtr.Zero, 0, 0) > 0) {
            if (message.id != 0x0312) continue;
            Report("down");
            while (Held(key) && Held(KeyShift) && Held(modifier)) Thread.Sleep(10);
            Report("up");
        }
        return 0;
    }
}
