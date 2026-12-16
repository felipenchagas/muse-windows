using System;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

class LauncherTests {
    static void Check(bool ok, string what) {
        if (!ok) throw new Exception("FAILED: "+what);
        Console.WriteLine("OK  "+what);
    }
    static void Fail(Action action, string what) {
        bool rejected = false;
        try { action(); } catch (InvalidDataException) { rejected = true; }
        Check(rejected,what);
    }
    static void Main(string[] args) {
        if (args.Length==3 && args[0]=="--shortcut-app-id") {
            ExeIdentity.SetShortcutAppId(args[1],args[2]);
            return;
        }
        if (args.Length==3 && args[0]=="--brand") {
            var launcher=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"MuseLauncher.exe");
            ExeIdentity.Copy(args[1],args[2],launcher);
            var info=System.Diagnostics.FileVersionInfo.GetVersionInfo(args[2]);
            Check(info.ProductName=="Muse Windows" && info.CompanyName=="Empresarial Web","Windows process identity");
            return;
        }
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        var tmp=Path.Combine(Path.GetTempPath(),"Muse tests "+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tmp);
        try {
            if(args.Length==1 && args[0]=="--preview") { Backdrop.Preview(); return; }
            if(args.Length==1 && args[0]=="--online") {
                var real=new Installer(tmp,(label,n)=>{if(n<0 || n%25==0) Console.WriteLine(label);});
                var installed=real.Update().GetAwaiter().GetResult();
                Check(File.Exists(Path.Combine(real.RuntimeDir(installed),"electron.exe")),"official Electron");
                var meta = new JavaScriptSerializer().Deserialize<Release>(File.ReadAllText(Path.Combine(real.AppDir(installed),"package.json")));
                Check(meta.version==installed.version,"downloaded version "+installed.version);
                Check(real.Update().GetAwaiter().GetResult().version==installed.version,"up to date");
                return;
            }
            Test(tmp);
        } finally {Directory.Delete(tmp,true);}
    }

    static void Test(string tmp) {
        var runtime=Path.Combine(tmp,"fixture.zip");
        using (var z=ZipFile.Open(runtime,ZipArchiveMode.Create)) {
            z.CreateEntry("electron.exe");
            z.CreateEntry("resources.pak");
        }
        var codec=new JavaScriptSerializer();
        var dist=AppDomain.CurrentDomain.BaseDirectory;
        var manifest=codec.Deserialize<Release>(File.ReadAllText(Path.Combine(dist,"manifest.json")));
        manifest.version="1.0.1";
        manifest.electronSha256=Installer.Sha(runtime);
        var root=Path.Combine(tmp,"installation");
        int engines=0, apps=0;
        bool offline=false;
        var tool=new Installer(root,(s,p)=>{},(url,file,limit)=>{
            if (offline) throw new WebException("offline");
            if (url.EndsWith("/manifest.json")) File.WriteAllText(file,codec.Serialize(manifest));
            else if (url.EndsWith("/MuseWindows.zip")) {
                Check(url.Contains("/v"+manifest.version+"/"),"exact release URL");
                File.Copy(Path.Combine(dist,"MuseWindows.zip"),file); apps++;
            } else { File.Copy(runtime,file); engines++; }
            return Task.FromResult(0);
        });
        Func<Release> update = ()=>tool.Update().GetAwaiter().GetResult();
        Check(update().version=="1.0.1","first install");
        Check(update().version=="1.0.1" && apps==1 && engines==1,"no duplicate download");
        var profile=Path.Combine(root,"profile");
        Directory.CreateDirectory(profile);
        File.WriteAllText(Path.Combine(profile,"sample"),"keep");
        manifest.version="1.0.2";
        Check(update().version=="1.0.2" && apps==2 && engines==1,"update without runtime download");
        Check(File.ReadAllText(Path.Combine(profile,"sample"))=="keep","profile preserved");
        manifest.version="1.0.1";
        Check(update().version=="1.0.2","downgrade rejected");
        manifest.version="1.0.3";
        manifest.appSha256=new string('0',64);
        Fail(()=>update(),"checksum mismatch rejected");
        Check(tool.Installed().version=="1.0.2","previous version retained");
        manifest.version="../x";
        Fail(()=>update(),"invalid version rejected");
        offline=true;
        try {update();throw new Exception("network failure expected");}
        catch(WebException) {Check(tool.Installed().version=="1.0.2","offline fallback");}
        var bad=Path.Combine(tmp,"bad.zip");
        using(var zip=ZipFile.Open(bad,ZipArchiveMode.Create)) zip.CreateEntry("../outside");
        Fail(()=>Installer.Unpack(bad,Path.Combine(tmp,"unpack"),1000),"unsafe archive rejected");
    }
}
