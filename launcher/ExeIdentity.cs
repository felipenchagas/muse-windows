using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;

// Copy the launcher icon and version information onto a separate Electron executable.
internal static class ExeIdentity {
    const int Icon = 3, IconGroup = 14, Version = 16;
    const uint LoadAsDataFile = 2;
    delegate bool ResourceNameCallback(IntPtr module, IntPtr type, IntPtr name, IntPtr context);
    delegate bool ResourceLanguageCallback(IntPtr module, IntPtr type, IntPtr name, ushort language, IntPtr context);

    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr LoadLibraryEx(string path, IntPtr reserved, uint flags);
    [DllImport("kernel32.dll")]
    static extern bool FreeLibrary(IntPtr module);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern bool EnumResourceNames(IntPtr module, IntPtr type, ResourceNameCallback callback, IntPtr context);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern bool EnumResourceLanguages(IntPtr module, IntPtr type, IntPtr name, ResourceLanguageCallback callback, IntPtr context);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr FindResourceEx(IntPtr module, IntPtr type, IntPtr name, ushort language);
    [DllImport("kernel32.dll")]
    static extern uint SizeofResource(IntPtr module, IntPtr resource);
    [DllImport("kernel32.dll")]
    static extern IntPtr LoadResource(IntPtr module, IntPtr resource);
    [DllImport("kernel32.dll")]
    static extern IntPtr LockResource(IntPtr resource);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern IntPtr BeginUpdateResource(string file, bool deleteExisting);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool UpdateResource(IntPtr update, IntPtr type, IntPtr name, ushort language, byte[] bytes, uint length);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool EndUpdateResource(IntPtr update, bool discard);

    static void Enumerate(IntPtr module, int resourceType, Action<IntPtr,IntPtr,ushort> action) {
        Exception error = null;
        EnumResourceNames(module,(IntPtr)resourceType,(loaded,type,name,_)=>{
            EnumResourceLanguages(loaded,type,name,(m,t,n,language,unused)=>{
                try { action(t,n,language); return true; }
                catch(Exception e) { error=e; return false; }
            },IntPtr.Zero);
            return error==null;
        },IntPtr.Zero);
        if (error!=null) throw error;
    }

    static IntPtr Load(string file) {
        var module=LoadLibraryEx(file,IntPtr.Zero,LoadAsDataFile);
        if (module==IntPtr.Zero) throw new Win32Exception();
        return module;
    }

    internal static void Copy(string source, string destination, string launcher) {
        if (File.Exists(destination)) return;
        var staged=destination+"."+Guid.NewGuid().ToString("N")+".tmp";
        try {
            File.Copy(source,staged);
            var update=BeginUpdateResource(staged,false);
            if (update==IntPtr.Zero) throw new Win32Exception();
            try {
                var original=Load(source);
                var branding=IntPtr.Zero;
                try {
                    branding=Load(launcher);
                    foreach(var resourceType in new[]{IconGroup, Icon, Version}) {
                        Enumerate(original,resourceType,(type,name,lang)=>{
                            if(!UpdateResource(update,type,name,lang,null,0)) throw new Win32Exception();
                        });
                        int added=0;
                        Enumerate(branding,resourceType,(type,name,lang)=>{
                            var resource=FindResourceEx(branding,type,name,lang);
                            var size=SizeofResource(branding,resource);
                            var data=LockResource(LoadResource(branding,resource));
                            if (data==IntPtr.Zero || size==0) throw new Win32Exception();
                            var bytes=new byte[size];
                            Marshal.Copy(data,bytes,0,bytes.Length);
                            if(!UpdateResource(update,type,name,lang,bytes,size)) throw new Win32Exception();
                            added++;
                        });
                        if(added==0) throw new InvalidDataException("Recurso de identidade ausente no launcher.");
                    }
                } finally {
                    if (branding!=IntPtr.Zero) FreeLibrary(branding);
                    FreeLibrary(original);
                }
                bool saved=EndUpdateResource(update,false);
                update=IntPtr.Zero;
                if(!saved) throw new Win32Exception();
            } finally {
                if(update!=IntPtr.Zero) EndUpdateResource(update,true);
            }
            File.Move(staged,destination);
        } finally {
            if (File.Exists(staged)) File.Delete(staged);
        }
    }
}
