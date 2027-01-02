using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

[ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IActivation {
    void GetActivateResult(out int result, [MarshalAs(UnmanagedType.IUnknown)] out object client);
}

[Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface ICompletion {
    void ActivateCompleted(IActivation operation);
}

[ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient {
    void Initialize(int mode, uint flags, long duration, long period, ref Format format, IntPtr session);
    void GetBufferSize(out uint frames);
    void GetStreamLatency(out long latency);
    void GetCurrentPadding(out uint frames);
    void IsFormatSupported();
    void GetMixFormat();
    void GetDevicePeriod();
    void Start();
    void Stop();
    void Reset();
    void SetEventHandle(IntPtr handle);
    void GetService(ref Guid id, [MarshalAs(UnmanagedType.IUnknown)] out object service);
}

[ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ICapture {
    void GetBuffer(out IntPtr data, out uint frames, out uint flags, IntPtr position, IntPtr timestamp);
    void ReleaseBuffer(uint frames);
    void GetNextPacketSize(out uint frames);
}

[StructLayout(LayoutKind.Sequential, Pack = 2)]
struct Format {
    public ushort tag, channels;
    public uint rate, bytesPerSecond;
    public ushort alignment, bits, extra;
}

[StructLayout(LayoutKind.Sequential)]
struct BlobVariant {
    public long type;
    public int size;
    public IntPtr data;
}

[ComVisible(true), Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAgileObject {}

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class HuddleAudio : ICompletion, IAgileObject {
    [DllImport("ole32.dll")]
    static extern int CoInitializeEx(IntPtr reserved, uint flags);

    [DllImport("Mmdevapi.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    static extern int ActivateAudioInterfaceAsync(string name, ref Guid iid, ref BlobVariant parameters,
        ICompletion callback, out IActivation operation);

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);

    readonly ManualResetEvent ready = new ManualResetEvent(false);

    int result;
    object audio;

    public void ActivateCompleted(IActivation operation) {
        try {
            operation.GetActivateResult(out result, out audio);
        } catch (Exception error) {
            result = error.HResult;
        } finally {
            ready.Set();
        }
    }

    IAudioClient Activate(uint pid, bool exclude) {
        var args = new int[] { 1, (int)pid, exclude ? 1 : 0 };
        var blob = new BlobVariant { type = 65, size = 12, data = Marshal.AllocCoTaskMem(12) };
        try {
            Marshal.Copy(args, 0, blob.data, args.Length);
            var id = typeof(IAudioClient).GUID;
            IActivation operation;
            Marshal.ThrowExceptionForHR(ActivateAudioInterfaceAsync(@"VAD\Process_Loopback", ref id, ref blob, this, out operation));
            if (!ready.WaitOne(5000)) throw new TimeoutException();
            GC.KeepAlive(operation);
            Marshal.ThrowExceptionForHR(result);
            return (IAudioClient)audio;
        } finally {
            Marshal.FreeCoTaskMem(blob.data);
        }
    }

    void Run(uint slick, IntPtr window) {
        uint target = slick;
        if (window != IntPtr.Zero && (GetWindowThreadProcessId(window, out target) == 0 || target == slick))
            throw new InvalidOperationException("No separate application to capture");
        var client = Activate(target, window == IntPtr.Zero);
        var format = new Format { tag = 1, channels = 2, rate = 48000, bytesPerSecond = 192000, alignment = 4, bits = 16 };
        // Shared process loopback, event driven, with format conversion.
        client.Initialize(0, 0x80060000, 0, 0, ref format, IntPtr.Zero);
        var id = typeof(ICapture).GUID;
        object service;
        client.GetService(ref id, out service);
        var capture = (ICapture)service;
        var available = new AutoResetEvent(false);
        client.SetEventHandle(available.SafeWaitHandle.DangerousGetHandle());
        uint capacity;
        client.GetBufferSize(out capacity);
        var stereo = new short[capacity * 2];
        var mono = new float[capacity];
        var bytes = new byte[capacity * 4];
        var output = Console.OpenStandardOutput();
        client.Start();
        output.WriteByte(1);
        output.Flush();
        while (available.WaitOne()) {
            uint frames;
            while (true) {
                capture.GetNextPacketSize(out frames);
                if (frames == 0) break;
                IntPtr buffer;
                uint flags;
                capture.GetBuffer(out buffer, out frames, out flags, IntPtr.Zero, IntPtr.Zero);
                bool silent = (flags & 2) != 0;
                if (!silent) Marshal.Copy(buffer, stereo, 0, (int)frames * 2);
                capture.ReleaseBuffer(frames);
                for (int i = 0; i < frames; i++)
                    mono[i] = silent ? 0 : (stereo[2*i] + stereo[2*i+1]) / 65536f;
                Buffer.BlockCopy(mono, 0, bytes, 0, (int)frames * 4);
                output.Write(bytes, 0, (int)frames * 4);
            }
        }
    }

    [MTAThread]
    static int Main(string[] args) {
        try {
            Marshal.ThrowExceptionForHR(CoInitializeEx(IntPtr.Zero, 0));
            new Thread(() => { Console.OpenStandardInput().ReadByte(); Environment.Exit(0); }) { IsBackground = true }.Start();
            new HuddleAudio().Run(uint.Parse(args[0]), new IntPtr(long.Parse(args[1])));
            return 0;
        } catch (Exception error) {
            Console.Error.WriteLine(error.GetType().Name + " " + error.HResult.ToString("X") + " " + error.Message);
            return 1;
        }
    }
}
