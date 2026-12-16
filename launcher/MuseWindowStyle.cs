using System;
using System.Runtime.InteropServices;

internal static class MuseWindowStyle {
    const int CaptionColor = 35;
    const int CaptionTextColor = 36;
    const int BorderColor = 34;

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref uint value, int size);

    static void SetColor(IntPtr window, int attribute, uint rgb) {
        uint color = ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >> 16);
        DwmSetWindowAttribute(window, attribute, ref color, sizeof(uint));
    }

    static int Main(string[] args) {
        long handle;
        uint expectedProcess, foundProcess;
        if (args.Length != 2 || !Int64.TryParse(args[0], out handle) || !UInt32.TryParse(args[1], out expectedProcess))
            return 1;
        var window = new IntPtr(handle);
        if (GetWindowThreadProcessId(window, out foundProcess) == 0 || foundProcess != expectedProcess)
            return 1;
        // Windows 11 supports these attributes. Older Windows retains its native dark caption.
        SetColor(window, CaptionColor, 0x090f22);
        SetColor(window, CaptionTextColor, 0xeef5ff);
        SetColor(window, BorderColor, 0x243958);
        return 0;
    }
}
