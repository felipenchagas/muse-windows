using System;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Reflection;

[assembly: AssemblyTitle("Muse Windows")]
[assembly: AssemblyCompany("Empresarial Web")]
[assembly: AssemblyProduct("Muse Windows")]
[assembly: AssemblyDescription("Instalação e atualizações do Muse Windows")]
[assembly: AssemblyVersion("1.0.0.0")]

public sealed class Release {
    public string version { get; set; }
    public string appSha256 { get; set; }
    public string electron { get; set; }
    public string electronSha256 { get; set; }
}

internal sealed class Installer {
    public const string Releases = "https://github.com/felipenchagas/muse-windows/releases/";
    internal readonly string Root;
    readonly Action<string,int> progress;
    readonly Func<string,string,long,Task> download;
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 8192 };
    string Current { get { return Path.Combine(Root, "current.json"); } }
    public Installer(string root, Action<string,int> show, Func<string,string,long,Task> fetch = null) {
        Root = root;
        Directory.CreateDirectory(root);
        progress = show;
        download = fetch ?? Download;
    }

    static bool ValidVersion(string value) {
        Version parsed;
        return Regex.IsMatch(value ?? "", @"\A\d{1,8}\.\d{1,8}\.\d{1,8}\z") &&
            Version.TryParse(value,out parsed) && parsed.ToString() == value;
    }
    internal Release Parse(string manifest) {
        var r = json.Deserialize<Release>(manifest);
        if (r == null || !ValidVersion(r.version) || !ValidVersion(r.electron) ||
            !Regex.IsMatch(r.appSha256 ?? "", @"\A[a-f0-9]{64}\z") ||
            !Regex.IsMatch(r.electronSha256 ?? "", @"\A[a-f0-9]{64}\z"))
            throw new InvalidDataException("Metadados de atualização inválidos.");
        return r;
    }

    internal string AppDir(Release r) { return Path.Combine(Root, "apps", r.version+"-"+r.appSha256.Substring(0,12)); }
    internal string RuntimeDir(Release r) { return Path.Combine(Root,"runtime",r.electron+"-"+r.electronSha256.Substring(0,12)); }
    static bool Ready(string dir, string hash, bool runtime) {
        string marker = Path.Combine(dir,".complete");
        return File.Exists(marker) && File.ReadAllText(marker) == hash &&
            (runtime ? File.Exists(Path.Combine(dir,"electron.exe")) && File.Exists(Path.Combine(dir,"resources.pak"))
            : File.Exists(Path.Combine(dir,"package.json")) && File.Exists(Path.Combine(dir,"main.cjs")));
    }
    internal Release Installed() {
        try {
            Release r = Parse(File.ReadAllText(Current));
            if (Ready(AppDir(r),r.appSha256,false) && Ready(RuntimeDir(r),r.electronSha256,true)) return r;
        } catch (Exception) {}
        return null;
    }

    internal static string Sha(string file) {
        using (var hash = SHA256.Create())
        using (var stream = File.OpenRead(file))
            return BitConverter.ToString(hash.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
    static bool Allowed(Uri u) {
        return u.Scheme == "https" && u.IsDefaultPort && u.UserInfo == "" &&
            (u.Host == "github.com" || u.Host == "release-assets.githubusercontent.com" ||
             u.Host == "objects.githubusercontent.com" || u.Host == "github-releases.githubusercontent.com");
    }
    async Task Download(string url, string file, long limit) {
        Uri u = new Uri(url);
        for (int i=0; i<8 && Allowed(u); i++) {
            var req = (HttpWebRequest)WebRequest.Create(u);
            req.UserAgent = "MuseWindowsLauncher/1.0";
            req.AllowAutoRedirect = false;
            req.CachePolicy = new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
            req.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
            var timer = new CancellationTokenSource(limit < 10000 ? 9000 : 30000);
            using (timer)
            using (timer.Token.Register(req.Abort))
            using (var res = (HttpWebResponse)await req.GetResponseAsync()) {
                int status = (int)res.StatusCode;
                if (status >= 300 && status <= 399) {
                    u = new Uri(u,res.Headers["Location"]);
                    continue;
                }
                if (status != 200 || res.ContentLength > limit) throw new InvalidDataException("Download inválido.");
                using (var src = res.GetResponseStream())
                using (var dest = new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                    var buffer = new byte[131072];
                    int n, previous = -1;
                    while ((n=await src.ReadAsync(buffer,0,buffer.Length))>0) {
                        if (dest.Position + n > limit) throw new InvalidDataException("Download maior que o esperado.");
                        dest.Write(buffer,0,n);
                        if (limit > 10000) timer.CancelAfter(30000);
                        if (limit > 50000000 && res.ContentLength > 0) {
                            int pct = (int)(dest.Position*100/res.ContentLength);
                            if (pct != previous) progress("Baixando componentes do Muse",pct);
                            previous=pct;
                        }
                    }
                }
                return;
            }
        }
        throw new InvalidDataException("Redirecionamento de download não permitido.");
    }

    internal static void Unpack(string file, string target, long maxBytes) {
        string prefix = Path.GetFullPath(target) + Path.DirectorySeparatorChar;
        Directory.CreateDirectory(target);
        using (var archive = ZipFile.OpenRead(file)) {
            if (archive.Entries.Count > 3000) throw new InvalidDataException("Pacote muito grande.");
            foreach (var entry in archive.Entries) {
                var name=entry.FullName.Replace('/','\\');
                if (name.Contains(":") || Path.IsPathRooted(name) || Array.IndexOf(name.Split('\\'),"..") >= 0)
                    throw new InvalidDataException("Caminho inválido no pacote.");
                var path = Path.GetFullPath(Path.Combine(target,name));
                if (!path.StartsWith(prefix,StringComparison.OrdinalIgnoreCase) || entry.Length > maxBytes)
                    throw new InvalidDataException("Conteúdo inválido no pacote.");
                maxBytes -= entry.Length;
                if (name.EndsWith("\\")) { Directory.CreateDirectory(path); continue; }
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                entry.ExtractToFile(path,false);
            }
        }
    }

    async Task InstallPart(string work, string url, string hash, string folder, bool runtime) {
        if (Ready(folder,hash,runtime)) return;
        progress(runtime ? "Baixando componentes do Muse…" : "Baixando a nova versão do Muse…",-1);
        var tmp = Path.Combine(work,runtime ? "runtime":"app");
        var zip = tmp+".zip";
        await download(url, zip, runtime ? 350000000 : 16000000);
        progress(runtime ? "Verificando e instalando o Electron…" : "Verificando os arquivos do Muse…",-1);
        if (Sha(zip) != hash) throw new InvalidDataException("O SHA-256 do pacote não confere.");
        Unpack(zip,tmp,runtime ? 1050000000 : 64000000);
        File.WriteAllText(Path.Combine(tmp,".complete"),hash);
        if (!Ready(tmp,hash,runtime)) throw new InvalidDataException("Pacote incompleto.");
        Directory.CreateDirectory(Path.GetDirectoryName(folder));
        if (Directory.Exists(folder)) Directory.Move(folder,folder+".incomplete-"+Guid.NewGuid().ToString("N"));
        Directory.Move(tmp,folder);
    }

    internal async Task<Release> Update() {
        var current = Installed();
        var work = Path.Combine(Root,"tmp-"+Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(work);
        try {
            progress("Procurando atualizações no GitHub…",-1);
            var file = Path.Combine(work,"manifest.json");
            await download(Releases+"latest/download/manifest.json",file,8192);
            var next = Parse(File.ReadAllText(file));
            if (current != null && new Version(next.version) <= new Version(current.version)) return current;
            await InstallPart(work,Releases+"download/v"+next.version+"/MuseWindows.zip",next.appSha256,AppDir(next),false);
            await InstallPart(work,"https://github.com/electron/electron/releases/download/v"+next.electron+
                "/electron-v"+next.electron+"-win32-x64.zip",next.electronSha256,RuntimeDir(next),true);
            if (File.Exists(Current)) File.Replace(file,Current,Path.Combine(Root,"previous.json"));
            else File.Move(file,Current);
            return next;
        } finally {
            try { Directory.Delete(work,true); } catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
    }

    internal void Start(Release release, bool mcp, string workbench) {
        string runtime = RuntimeDir(release);
        string exe = Path.Combine(runtime,"Muse.exe");
        progress("Preparando a janela do Muse…",-1);
        ExeIdentity.Copy(Path.Combine(runtime,"electron.exe"),exe,Application.ExecutablePath);
        var start = new ProcessStartInfo(exe, "\""+AppDir(release)+"\""+(mcp?" --mcp":""));
        start.UseShellExecute = false;
        start.WorkingDirectory = AppDir(release);
        start.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
        start.EnvironmentVariables.Remove("MUSE_WORKBENCH_ROOT");
        if (workbench != null) start.EnvironmentVariables["MUSE_WORKBENCH_ROOT"] = workbench;
        Process.Start(start);
    }

    internal void InstallShortcut(string workbench) {
        string self = Application.ExecutablePath;
        string target = Path.Combine(Root,"MuseLauncher.exe");
        if (!String.Equals(self,target,StringComparison.OrdinalIgnoreCase)) {
            string copy = target+"."+Guid.NewGuid().ToString("N");
            File.Copy(self,copy);
            if (File.Exists(target)) File.Replace(copy,target,null);
            else File.Move(copy,target);
        }
        if (workbench != null) {
            File.WriteAllText(Path.Combine(workbench,"data","desktop","use-github-launcher"),"1");
            return;
        }
        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        if (!Directory.Exists(desktop)) return;
        string link = Path.Combine(desktop,"Muse Windows.lnk");
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic shortcut = shell.CreateShortcut(link);
        if (File.Exists(link) && !String.Equals((string)shortcut.TargetPath,target,StringComparison.OrdinalIgnoreCase)) return;
        shortcut.TargetPath = target;
        shortcut.WorkingDirectory = Root;
        shortcut.Description = "Verificar atualizações e abrir o Muse";
        shortcut.IconLocation = target+",0";
        shortcut.Save();
        ExeIdentity.SetShortcutAppId(link,"EmpresarialWeb.Muse.Windows");
    }
}

internal sealed class Launcher : Form {
    readonly Backdrop art = new Backdrop();
    readonly Stopwatch elapsed = Stopwatch.StartNew();
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval=33 };
    string status = "Iniciando…";
    string version;
    int progress = -1;
    int hover;
    Point? drag;
    readonly bool mcp;
    readonly int parentPid;
    readonly string workbench;
    readonly Installer installer;

    Launcher(bool useMcp, int waitFor, string workbenchRoot) {
        mcp = useMcp;
        parentPid = waitFor;
        workbench = workbenchRoot;
        installer = new Installer(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MuseWindows"),ShowProgress);
        AutoScaleMode=AutoScaleMode.None;
        Text = "Muse Windows · Empresarial Web";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        ClientSize = new Size(Backdrop.Width,Backdrop.Height);
        FormBorderStyle = FormBorderStyle.None;
        DoubleBuffered = true;
        StartPosition = FormStartPosition.CenterScreen;
        MaximizeBox = false;
        BackColor = Color.FromArgb(26,27,30);
        ForeColor = Color.White;
        var existing=installer.Installed();
        version=existing==null?"Primeira instalação":"Versão "+existing.version;
        AccessibleName="Muse Windows";
        using(var shape=Backdrop.Round(0,0,ClientSize.Width,ClientSize.Height,20)) Region=new Region(shape);
        timer.Tick += delegate { if (WindowState != FormWindowState.Minimized) Invalidate(); };
        timer.Start();
        FormClosed += delegate {timer.Dispose(); art.Dispose();};
        MouseMove += (s,e) => {
            if (drag.HasValue && e.Button==MouseButtons.Left) {
                Location=new Point(Left+e.X-drag.Value.X,Top+e.Y-drag.Value.Y);
            }
            hover=Backdrop.Hit(e.Location);
            Cursor=hover==0 ? Cursors.Default : Cursors.Hand;
        };
        MouseLeave += delegate { hover=0; };
        MouseDown += (s,e)=>{if(e.Button==MouseButtons.Left && Backdrop.Hit(e.Location)==0)drag=e.Location;};
        MouseUp += (s,e)=>{
            int hit=Backdrop.Hit(e.Location);
            if (!drag.HasValue && e.Button==MouseButtons.Left && hit==2) Close();
            if (!drag.HasValue && e.Button==MouseButtons.Left && hit==1) WindowState=FormWindowState.Minimized;
            drag=null;
        };
        Shown += async delegate { await Launch(); };
    }

    protected override void OnPaint(PaintEventArgs e) {
        art.Draw(e.Graphics,elapsed.Elapsed.TotalSeconds,status,progress,version,hover);
    }

    void ShowProgress(string text,int percent) {
        if (IsDisposed) return;
        if (InvokeRequired) { BeginInvoke(new Action<string,int>(ShowProgress),text,percent); return; }
        status=text;
        AccessibleDescription=text;
        progress=percent;
    }

    async Task Launch() {
        try {
            Release release;
            bool offline = false;
            if (parentPid > 0) {
                ShowProgress("Aguardando o Muse salvar a sessão…",-1);
                await Task.Run(() => {
                    try {
                        using(var parent=Process.GetProcessById(parentPid))
                            if (!parent.WaitForExit(20000)) throw new IOException("O Muse ainda está encerrando. Tente novamente.");
                    } catch (ArgumentException) { }
                });
            }
            try { release = await Task.Run(()=>installer.Update()); }
            catch (Exception error) {
                release = installer.Installed();
                if (release == null) throw;
                ShowProgress("Atualização indisponível. Abrindo a versão instalada…",-1);
                offline = true;
                try { File.WriteAllText(Path.Combine(installer.Root,"update.log"),DateTime.UtcNow.ToString("u")+" "+error.GetType().Name); }
                catch (IOException) {} catch (UnauthorizedAccessException) {}
            }
            if (offline) await Task.Delay(1100);
            if (IsDisposed) return;
            version="Versão "+release.version;
            ShowProgress("Abrindo o Muse…",100);
            await Task.Delay(Math.Max(320,2100-(int)elapsed.ElapsedMilliseconds));
            if (IsDisposed) return;
            try { installer.InstallShortcut(workbench); } catch (Exception) { /* O app também funciona pelo download original. */ }
            installer.Start(release,mcp,workbench);
        } catch (Exception e) {
            MessageBox.Show(this,"Não foi possível iniciar o Muse. Confira sua conexão e tente novamente.\n\n"+e.Message,
                Text,MessageBoxButtons.OK,MessageBoxIcon.Warning);
        } finally { Close(); }
    }

    [STAThread] static void Main(string[] args) {
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        if (!Environment.Is64BitOperatingSystem) { MessageBox.Show("O Muse Windows requer Windows de 64 bits."); return; }
        using (var mutex=new Mutex(false,@"Local\MuseWindowsLauncher-v1")) {
            try { if (!mutex.WaitOne(0)) return; } catch (AbandonedMutexException) {}
            try {
                int wait = 0;
                int waitIndex = Array.IndexOf(args,"--wait-for");
                if (waitIndex >= 0 && waitIndex + 1 < args.Length) Int32.TryParse(args[waitIndex+1],out wait);
                string workbench = null;
                int rootIndex = Array.IndexOf(args,"--workbench");
                if (rootIndex >= 0 && rootIndex + 1 < args.Length) {
                    string candidate = Path.GetFullPath(args[rootIndex+1]);
                    if (Directory.Exists(Path.Combine(candidate,"data","desktop")) &&
                        File.Exists(Path.Combine(candidate,"MuseWindows.exe"))) workbench=candidate;
                    else { MessageBox.Show("O perfil local do Muse não foi encontrado."); return; }
                }
                Application.Run(new Launcher(Array.IndexOf(args,"--mcp")>=0,wait,workbench));
            }
            finally { mutex.ReleaseMutex(); }
        }
    }
}
