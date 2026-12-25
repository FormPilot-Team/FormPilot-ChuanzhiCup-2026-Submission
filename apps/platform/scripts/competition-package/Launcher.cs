// FormPilot in one file: this program carries the built site behind its own code (added by build_package.py) and
// serves it on http://localhost:4175 (or the next free port) straight from there. Nothing is installed or unpacked, except the small coach
// service script, which goes to the temporary folder on computers that have Node and the local language model.
//
// Layout behind the program: file contents, index (path, offset, length, gzip, hash per line), index offset and
// length (two Int64), "FPACK001". Compiled with the csc.exe that is part of Windows, so C# 5 only.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("FormPilot")]
[assembly: AssemblyProduct("FormPilot智能运动训练与动作评估Web平台")]
[assembly: AssemblyCompany("FormPilot")]
[assembly: AssemblyVersion(FormPilot.Program.Version + ".0")]
[assembly: AssemblyFileVersion(FormPilot.Program.Version + ".0")]

namespace FormPilot
{
    static class Program
    {
        public const string Version = "0.0.0"; // replaced by build_package.py
        /// <summary>The first free one is used. Training records belong to the address, so the order must not change.</summary>
        public static readonly int[] Ports = { 4175, 4185, 4195 };

        [STAThread]
        static int Main(string[] args)
        {
            bool quiet = Array.IndexOf(args, "--server-only") >= 0; // for tests: no window, runs until it is ended; --no-model: as on a computer without the language model
            bool first;
            using (Mutex single = new Mutex(true, "Local\\FormPilot_Web", out first))
            {
                Application.EnableVisualStyles();
                if (!first)
                {
                    MessageBox.Show("FormPilot 已经在运行了。\n请在任务栏找到它的小窗口，点“打开页面”。", "FormPilot", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return 0;
                }
                try
                {
                    using (Coach coach = new Coach())
                    using (Site site = new Site(new Pack(Assembly.GetExecutingAssembly().Location), coach))
                    {
                        site.Start();
                        if (Array.IndexOf(args, "--no-model") < 0) coach.Start(site.Pack);
                        if (quiet) Thread.Sleep(Timeout.Infinite);
                        Browser.Open(site.Address);
                        Application.Run(new MainWindow(site, coach));
                    }
                    return 0;
                }
                catch (HttpListenerException)
                {
                    MessageBox.Show("本机的 4175、4185、4195 端口都被别的程序占用了。\n请重启电脑，再打开一次。", "FormPilot", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                }
                catch (InvalidDataException error)
                {
                    MessageBox.Show(error.Message + "\n请重新复制一份 FormPilot 再打开。", "FormPilot", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                return 1;
            }
        }
    }

    static class Browser
    {
        /// <summary>Edge as a window of its own (no address bar), or the default browser where Edge is missing.</summary>
        public static void Open(string address)
        {
            foreach (Environment.SpecialFolder root in new[] { Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.ProgramFiles })
            {
                string edge = Path.Combine(Environment.GetFolderPath(root), "Microsoft\\Edge\\Application\\msedge.exe");
                if (!File.Exists(edge)) continue;
                IntPtr older = Window();
                Process.Start(new ProcessStartInfo(edge, "--app=" + address + " --start-maximized") { UseShellExecute = false });
                new Thread(delegate() { Enlarge(older); }) { IsBackground = true }.Start();
                return;
            }
            Process.Start(address);
        }

        /// <summary>An Edge that is already running ignores --start-maximized and opens half a screen.</summary>
        static void Enlarge(IntPtr older)
        {
            for (int i = 0; i < 40; i++)
            {
                Thread.Sleep(250);
                IntPtr window = Window();
                if (window != IntPtr.Zero && window != older) { ShowWindow(window, 3); return; }
            }
        }

        static IntPtr Window() { return FindWindow("Chrome_WidgetWin_1", "FormPilot · AI 动作训练"); } // the home page sets this title (App.tsx)

        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string type, string title);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);
    }

    sealed class Entry
    {
        public long Offset, Length;
        public bool Gzip;
        public string Tag;
    }

    /// <summary>The files carried behind the program.</summary>
    sealed class Pack
    {
        readonly string path;
        readonly Dictionary<string, Entry> entries = new Dictionary<string, Entry>(StringComparer.OrdinalIgnoreCase);

        public Pack(string path)
        {
            this.path = path;
            using (FileStream file = Read())
            using (BinaryReader reader = new BinaryReader(file))
            {
                file.Seek(-24, SeekOrigin.End);
                long offset = reader.ReadInt64(), length = reader.ReadInt64();
                if (Encoding.ASCII.GetString(reader.ReadBytes(8)) != "FPACK001" || offset < 0 || length <= 0 || offset + length + 24 != file.Length)
                    throw new InvalidDataException("FormPilot 的文件不完整，可能没有复制完。");
                file.Seek(offset, SeekOrigin.Begin);
                foreach (string line in Encoding.UTF8.GetString(reader.ReadBytes((int)length)).Split('\n'))
                {
                    string[] part = line.Split('\t');
                    if (part.Length != 5) continue;
                    entries[part[0]] = new Entry { Offset = long.Parse(part[1]), Length = long.Parse(part[2]), Gzip = part[3] == "1", Tag = part[4] };
                }
            }
        }

        public Entry Find(string name)
        {
            Entry entry;
            return entries.TryGetValue(name, out entry) ? entry : null;
        }

        public FileStream Read() { return new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 16, FileOptions.RandomAccess); }

        public void Extract(string name, string target)
        {
            Entry entry = Find(name);
            using (FileStream source = Read())
            using (FileStream file = File.Create(target))
            {
                source.Seek(entry.Offset, SeekOrigin.Begin);
                byte[] data = new BinaryReader(source).ReadBytes((int)entry.Length);
                if (entry.Gzip) { using (GZipStream plain = new GZipStream(new MemoryStream(data), CompressionMode.Decompress)) plain.CopyTo(file); }
                else file.Write(data, 0, data.Length);
            }
        }
    }

    /// <summary>A small web server that only this computer can reach.</summary>
    sealed class Site : IDisposable
    {
        static readonly Dictionary<string, string> Types = new Dictionary<string, string>
        {
            { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".mjs", "text/javascript; charset=utf-8" },
            { ".css", "text/css; charset=utf-8" }, { ".json", "application/json; charset=utf-8" }, { ".txt", "text/plain; charset=utf-8" }, { ".md", "text/plain; charset=utf-8" },
            { ".svg", "image/svg+xml" }, { ".png", "image/png" }, { ".jpg", "image/jpeg" }, { ".jpeg", "image/jpeg" }, { ".webp", "image/webp" }, { ".gif", "image/gif" }, { ".ico", "image/x-icon" }, { ".avif", "image/avif" },
            { ".webm", "video/webm" }, { ".mp4", "video/mp4" }, { ".mp3", "audio/mpeg" }, { ".ogg", "audio/ogg" }, { ".wav", "audio/wav" }, { ".m4a", "audio/mp4" },
            { ".wasm", "application/wasm" }, { ".glb", "model/gltf-binary" }, { ".gltf", "model/gltf+json" }, { ".woff2", "font/woff2" }, { ".woff", "font/woff" }, { ".ttf", "font/ttf" },
        };

        const string CoachPath = "/v1/coach/flow/";
        public readonly Pack Pack;
        readonly Coach coach;
        HttpListener listener;
        public string Address { get; private set; }

        public Site(Pack pack, Coach coach) { Pack = pack; this.coach = coach; }

        public void Start()
        {
            if (Pack.Find("index.html") == null) throw new InvalidDataException("FormPilot 的文件不完整。");
            for (int i = 0; ; i++)
            {
                Address = "http://localhost:" + Program.Ports[i] + "/";
                listener = new HttpListener();
                listener.Prefixes.Add(Address);
                try { listener.Start(); break; }
                catch (HttpListenerException) { if (i == Program.Ports.Length - 1) throw; }
            }
            ThreadPool.SetMinThreads(24, 24); // a page asks for several films and scripts at once
            for (int i = 0; i < 4; i++) listener.BeginGetContext(Accept, null);
        }

        void Accept(IAsyncResult result)
        {
            HttpListenerContext context;
            try { context = listener.EndGetContext(result); }
            catch (HttpListenerException) { if (listener.IsListening) listener.BeginGetContext(Accept, null); return; }
            catch (ObjectDisposedException) { return; }
            try { listener.BeginGetContext(Accept, null); } catch (Exception) { }
            try { Answer(context.Request, context.Response); }
            catch (Exception) { context.Response.Abort(); return; } // the page moved on in the middle of a film
            try { context.Response.Close(); } catch (Exception) { }
        }

        void Answer(HttpListenerRequest request, HttpListenerResponse response)
        {
            if (request.Url.AbsolutePath.StartsWith(CoachPath)) { Forward(request, response); return; }
            if (request.HttpMethod != "GET" && request.HttpMethod != "HEAD") { response.StatusCode = 405; return; }
            string name = Uri.UnescapeDataString(request.Url.AbsolutePath).TrimStart('/');
            if (name.Length > 0 && !name.EndsWith("/") && Pack.Find(name) == null && Pack.Find(name + "/index.html") != null)
            {
                response.Redirect("/" + name + "/" + request.Url.Query);
                return;
            }
            if (name.Length > 0 && name.EndsWith("/") && Pack.Find(name + "index.html") != null) name += "index.html";
            // Pages have no file extension; the app itself decides what to show for them.
            if (Pack.Find(name) == null && !Path.HasExtension(name)) name = "index.html";
            Entry entry = Pack.Find(name);
            if (entry == null) { response.StatusCode = 404; return; }

            string type;
            response.ContentType = Types.TryGetValue(Path.GetExtension(name).ToLowerInvariant(), out type) ? type : "application/octet-stream";
            string tag = "\"" + entry.Tag + "\"";
            response.Headers["ETag"] = tag;
            response.Headers["Cache-Control"] = "no-cache"; // always ask, so a newer FormPilot never shows an old film
            response.Headers["X-Content-Type-Options"] = "nosniff";
            if (request.Headers["If-None-Match"] == tag) { response.StatusCode = 304; return; }

            long start = 0, end = entry.Length - 1;
            if (entry.Gzip) response.Headers["Content-Encoding"] = "gzip";
            else
            {
                response.Headers["Accept-Ranges"] = "bytes";
                string range = request.Headers["Range"], same = request.Headers["If-Range"];
                if (range != null && range.StartsWith("bytes=") && range.IndexOf(',') < 0 && (same == null || same == tag))
                {
                    string[] part = range.Substring(6).Split('-');
                    long from, to;
                    bool hasFrom = long.TryParse(part[0], out from), hasTo = long.TryParse(part.Length > 1 ? part[1] : "", out to);
                    if (hasFrom) { start = from; if (hasTo) end = Math.Min(to, end); }
                    else if (hasTo) start = Math.Max(0, entry.Length - to);
                    if (start > end) { response.StatusCode = 416; response.Headers["Content-Range"] = "bytes */" + entry.Length; return; }
                    response.StatusCode = 206;
                    response.Headers["Content-Range"] = "bytes " + start + "-" + end + "/" + entry.Length;
                }
            }
            long left = end - start + 1;
            response.ContentLength64 = left;
            if (request.HttpMethod == "HEAD") return;
            byte[] buffer = new byte[1 << 18];
            using (FileStream file = Pack.Read())
            {
                file.Seek(entry.Offset + start, SeekOrigin.Begin);
                while (left > 0)
                {
                    int read = file.Read(buffer, 0, (int)Math.Min(buffer.Length, left));
                    if (read <= 0) throw new EndOfStreamException();
                    response.OutputStream.Write(buffer, 0, read);
                    left -= read;
                }
            }
        }

        /// <summary>Questions to the coach go through this address, so the page does not need to know the service's port.</summary>
        void Forward(HttpListenerRequest request, HttpListenerResponse response)
        {
            string origin = request.Headers["Origin"];
            if (coach.Port == 0 || (origin != null && origin != Address.TrimEnd('/'))) { response.StatusCode = 503; return; }
            HttpWebRequest question = Coach.Request(coach.Port, request.Url.AbsolutePath);
            question.Method = request.HttpMethod; question.Timeout = question.ReadWriteTimeout = 180000;
            if (request.HasEntityBody)
            {
                question.ContentType = request.ContentType; question.ContentLength = request.ContentLength64;
                using (Stream body = question.GetRequestStream()) request.InputStream.CopyTo(body);
            }
            HttpWebResponse reply;
            try { reply = (HttpWebResponse)question.GetResponse(); }
            catch (WebException error)
            {
                reply = error.Response as HttpWebResponse;
                if (reply == null) { response.StatusCode = 503; return; }
            }
            using (reply)
            using (Stream source = reply.GetResponseStream())
            {
                response.StatusCode = (int)reply.StatusCode; response.ContentType = reply.ContentType;
                response.Headers["Cache-Control"] = "no-store"; response.SendChunked = true;
                byte[] buffer = new byte[8192];
                int read;
                while ((read = source.Read(buffer, 0, buffer.Length)) > 0) { response.OutputStream.Write(buffer, 0, read); response.OutputStream.Flush(); } // sentence by sentence
            }
        }

        public void Dispose() { if (listener != null) listener.Close(); }
    }

    /// <summary>
    /// Free questions to the coach need Node and a local Ollama with the pinned model. Where both are installed they
    /// are started here and stopped with the window; elsewhere the page answers from its rules and knowledge base.
    /// </summary>
    sealed class Coach : IDisposable
    {
        const string Model = "qwen3:4b-instruct-2507-q4_K_M";
        const int OwnPort = 11441;
        const string Rules = "用规则和知识库回答";
        Pack pack;
        readonly Family family = new Family();
        public volatile string Status = Rules;
        /// <summary>Where the service listens, 0 while there is none.</summary>
        public volatile int Port;

        public void Start(Pack pack)
        {
            this.pack = pack;
            new Thread(Run) { IsBackground = true }.Start();
        }

        void Run()
        {
            Status = Rules;
            try
            {
                string node = Tool("node.exe", "nodejs");
                int model = node == null ? 0 : ModelPort();
                if (model == 0) return;
                Status = "正在连接本机大模型…";
                string folder = Path.Combine(Path.GetTempPath(), "FormPilot-" + Program.Version);
                Directory.CreateDirectory(folder);
                string script = Path.Combine(folder, "coach-service.mjs");
                pack.Extract("coach/coach-service.mjs", script);
                int port = FreePort();
                ProcessStartInfo start = new ProcessStartInfo(node, "\"" + script + "\"") { WorkingDirectory = folder };
                start.EnvironmentVariables["COACH_OLLAMA_PORT"] = model.ToString();
                start.EnvironmentVariables["COACH_PORT"] = port.ToString();
                start.EnvironmentVariables["COACH_ORIGINS"] = Origin;
                start.EnvironmentVariables["COACH_MODEL_ORDER"] = "local";
                family.Start(start);
                for (int i = 0; i < 40; i++)
                {
                    string health = Text(Request(port, "/v1/coach/flow/health"));
                    if (health != null && health.IndexOf("\"ready\"", StringComparison.Ordinal) >= 0) { Port = port; Status = "已连接本机大模型"; return; }
                    Thread.Sleep(500);
                }
            }
            catch (Exception) { }
            Status = Rules;
        }

        const string Origin = "http://localhost:4175";

        /// <summary>A request the service accepts; it only answers its own page.</summary>
        public static HttpWebRequest Request(int port, string path)
        {
            HttpWebRequest request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + path);
            request.Proxy = null; request.Timeout = request.ReadWriteTimeout = 4000;
            request.Headers["Origin"] = Origin;
            return request;
        }

        static string Text(HttpWebRequest request)
        {
            try
            {
                using (WebResponse response = request.GetResponse())
                using (StreamReader reader = new StreamReader(response.GetResponseStream(), Encoding.UTF8)) return reader.ReadToEnd();
            }
            catch (WebException) { return null; }
        }

        static int FreePort()
        {
            TcpListener probe = new TcpListener(IPAddress.Loopback, 0);
            probe.Start();
            try { return ((IPEndPoint)probe.LocalEndpoint).Port; } finally { probe.Stop(); }
        }

        /// <summary>The port of an Ollama that has the model, started here if need be; 0 without one.</summary>
        int ModelPort()
        {
            foreach (int port in new[] { 11434, OwnPort }) if (HasModel(port)) return port;
            string models = null;
            List<string> roots = new List<string>();
            roots.Add(Environment.GetEnvironmentVariable("OLLAMA_MODELS"));
            roots.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".ollama\\models"));
            foreach (DriveInfo drive in DriveInfo.GetDrives()) if (drive.DriveType == DriveType.Fixed && drive.IsReady) roots.Add(drive.Name + "AI\\Models\\Ollama");
            foreach (string root in roots)
                if (models == null && !string.IsNullOrEmpty(root) && File.Exists(Path.Combine(root, "manifests\\registry.ollama.ai\\library\\" + Model.Replace(':', '\\')))) models = root;
            string ollama = models == null ? null : Tool("ollama.exe", "Ollama");
            if (ollama == null) return 0;
            ProcessStartInfo start = new ProcessStartInfo(ollama, "serve");
            start.EnvironmentVariables["OLLAMA_HOST"] = "127.0.0.1:" + OwnPort;
            start.EnvironmentVariables["OLLAMA_MODELS"] = models;
            family.Start(start);
            for (int i = 0; i < 40; i++) { if (HasModel(OwnPort)) return OwnPort; Thread.Sleep(500); }
            return 0;
        }

        static bool HasModel(int port)
        {
            string tags = Text(Request(port, "/api/tags"));
            return tags != null && tags.IndexOf("\"" + Model + "\"", StringComparison.Ordinal) >= 0;
        }

        /// <summary>A program from PATH or one of the usual folders.</summary>
        static string Tool(string name, string folder)
        {
            List<string> places = new List<string>((Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'));
            places.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), folder));
            places.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs\\" + folder));
            foreach (DriveInfo drive in DriveInfo.GetDrives()) if (drive.DriveType == DriveType.Fixed && drive.IsReady) places.Add(drive.Name + "AI\\" + folder);
            foreach (string place in places)
            {
                try { string path = Path.Combine(place.Trim().Trim('"'), name); if (Path.IsPathRooted(path) && File.Exists(path)) return path; }
                catch (ArgumentException) { }
            }
            return null;
        }

        public void Dispose() { family.Dispose(); }
    }

    /// <summary>Helper programs that Windows ends together with this one, however it ends.</summary>
    sealed class Family : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        struct Limits
        {
            public long PerProcessTime, PerJobTime; public uint Flags; public UIntPtr MinSet, MaxSet; public uint ActiveProcesses; public UIntPtr Affinity; public uint Priority, Scheduling;
            public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
            public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
        }
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr security, string name);
        [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
        [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

        readonly IntPtr job = CreateJobObject(IntPtr.Zero, null);

        public Family()
        {
            Limits limits = new Limits { Flags = 0x2000 }; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(typeof(Limits)));
        }

        public void Start(ProcessStartInfo info)
        {
            info.UseShellExecute = false; info.CreateNoWindow = true;
            using (Process process = Process.Start(info)) AssignProcessToJobObject(job, process.Handle);
        }

        public void Dispose() { CloseHandle(job); }
    }

    sealed class MainWindow : Form
    {
        public MainWindow(Site site, Coach coach)
        {
            AutoScaleDimensions = new SizeF(96, 96); AutoScaleMode = AutoScaleMode.Dpi;
            Text = "FormPilot " + Program.Version; Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            ClientSize = new Size(440, 210); FormBorderStyle = FormBorderStyle.FixedSingle; MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen; BackColor = Color.FromArgb(250, 248, 243); Font = new Font("Microsoft YaHei UI", 9.5f);
            Label title = Line("FormPilot 正在运行", 24, 34, Color.FromArgb(32, 44, 56)); title.Font = new Font("Microsoft YaHei UI", 15f, FontStyle.Bold);
            Line("页面没有自动打开，或者不小心关掉了，点“打开页面”。\n关掉这个窗口，FormPilot 就退出。", 66, 46, Color.FromArgb(92, 104, 116));
            Label status = Line("", 116, 24, Color.FromArgb(92, 104, 116));
            Button open = Command("打开页面", 24, true), quit = Command("退出", 160, false);
            open.Click += delegate { Browser.Open(site.Address); };
            quit.Click += delegate { Close(); };
            AcceptButton = open;
            System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 500, Enabled = true };
            timer.Tick += delegate { status.Text = "AI 教练自由提问：" + coach.Status; };
            FormClosed += delegate { timer.Dispose(); };
        }

        Label Line(string text, int top, int height, Color color)
        {
            Label label = new Label { Text = text, Left = 24, Top = top, Width = 392, Height = height, ForeColor = color };
            Controls.Add(label);
            return label;
        }

        Button Command(string text, int left, bool main)
        {
            Button button = new Button { Text = text, Left = left, Top = 152, Width = 120, Height = 36, FlatStyle = FlatStyle.Flat };
            button.BackColor = main ? Color.FromArgb(21, 128, 102) : Color.White; button.ForeColor = main ? Color.White : Color.FromArgb(32, 44, 56);
            button.FlatAppearance.BorderColor = main ? button.BackColor : Color.FromArgb(208, 212, 216);
            Controls.Add(button);
            return button;
        }
    }
}
