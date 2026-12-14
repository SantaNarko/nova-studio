// Nova Studio - Android tools: a one-click Android SDK + emulator, kept in Nova Studio's own folder.
// Everything is downloaded from the official sources (Adoptium for Java, Google for the Android SDK).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const AVD = 'Nova_Phone';
const API = '35';
const CMDLINE_BUILD = '11076708';
const WIN = process.platform === 'win32';

// Windows: the emulator sometimes opens its window above or beside the screen (it remembers a place from
// another monitor or another screen size). This finds the emulator window and moves it back onto the screen.
const FIX_WINDOW_PS = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public class NovaWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
Add-Type -AssemblyName System.Windows.Forms
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$ids = @(Get-Process -Name qemu-system-x86_64*,emulator* -ErrorAction SilentlyContinue | ForEach-Object { [uint32]$_.Id })
$fixed = 0
[NovaWin]::EnumWindows({ param($h, $p)
  $wpid = [uint32]0; [void][NovaWin]::GetWindowThreadProcessId($h, [ref]$wpid)
  if ($ids -contains $wpid -and [NovaWin]::IsWindowVisible($h)) {
    $r = New-Object NovaWin+RECT; [void][NovaWin]::GetWindowRect($h, [ref]$r)
    $w = $r.R - $r.L; $hh = $r.B - $r.T
    if ($w -gt 150 -and $hh -gt 150) {
      $off = $r.T -lt $wa.Top -or $r.L -lt $wa.Left -or $r.B -gt $wa.Bottom -or $r.R -gt $wa.Right
      if ($off) {
        $x = [Math]::Max($wa.Left + 20, [Math]::Min($r.L, $wa.Right - $w - 20)); $y = [Math]::Max($wa.Top, $wa.Top + [int](($wa.Height - $hh) / 2))
        [void][NovaWin]::SetWindowPos($h, [IntPtr]::Zero, $x, $y, 0, 0, 0x0015); $script:fixed++
      }
    }
  }
  return $true }, [IntPtr]::Zero) | Out-Null
"fixed=$fixed"
`;

module.exports = function setupAndroid({ app, ipcMain, net, getWin }) {
  const base = () => path.join(app.getPath('userData'), 'sdk');
  const sdkRoot = () => path.join(base(), 'android');
  const jdkRoot = () => path.join(base(), 'jdk');
  const avdHome = () => path.join(base(), 'avd');
  const exe = (p) => (WIN ? p + '.exe' : p);
  const bat = (p) => (WIN ? p + '.bat' : p);
  const imageAbi = () => (process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64');
  const imagePkg = () => `system-images;android-${API};google_apis;${imageAbi()}`;
  const send = (m) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('android:progress', m); };

  function javaHome() {
    if (!fs.existsSync(jdkRoot())) return null;
    const dir = fs.readdirSync(jdkRoot()).find((d) => d.startsWith('jdk'));
    if (!dir) return null;
    const mac = path.join(jdkRoot(), dir, 'Contents', 'Home');
    return fs.existsSync(mac) ? mac : path.join(jdkRoot(), dir);
  }
  // Runs sdkmanager / avdmanager straight through Java (no .bat / shell script in between:
  // on Windows cmd.exe does not pass the licence answers through, and paths with spaces break).
  function javaTool(name) {
    const home = path.join(sdkRoot(), 'cmdline-tools', 'latest');
    const main = name === 'sdkmanager' ? 'com.android.sdklib.tool.sdkmanager.SdkManagerCli' : 'com.android.sdklib.tool.AvdManagerCli';
    const prop = name === 'sdkmanager' ? '-Dcom.android.sdklib.toolsdir=' : '-Dcom.android.sdkmanager.toolsdir=';
    return { file: path.join(javaHome(), 'bin', exe('java')), pre: [prop + home, '-classpath', path.join(home, 'lib', name + '-classpath.jar'), main] };
  }
  const tools = () => ({
    sdkmanager: path.join(sdkRoot(), 'cmdline-tools', 'latest', 'bin', bat('sdkmanager')),
    avdmanager: path.join(sdkRoot(), 'cmdline-tools', 'latest', 'bin', bat('avdmanager')),
    emulator: path.join(sdkRoot(), 'emulator', exe('emulator')),
    adb: path.join(sdkRoot(), 'platform-tools', exe('adb')),
  });

  // Used by the terminal, Flutter and builds so they find Java and the Android SDK.
  function patchEnv(env) {
    const jh = javaHome();
    if (!jh && !fs.existsSync(sdkRoot())) return env;
    const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
    const extra = [];
    if (jh) { env.JAVA_HOME = jh; extra.push(path.join(jh, 'bin')); }
    if (fs.existsSync(sdkRoot())) {
      env.ANDROID_HOME = env.ANDROID_SDK_ROOT = sdkRoot();
      env.ANDROID_AVD_HOME = avdHome();
      extra.push(path.join(sdkRoot(), 'platform-tools'), path.join(sdkRoot(), 'emulator'), path.join(sdkRoot(), 'cmdline-tools', 'latest', 'bin'));
    }
    env[key] = extra.join(path.delimiter) + path.delimiter + (env[key] || '');
    return env;
  }
  const env = () => patchEnv({ ...process.env });

  function status() {
    const t = tools();
    const avd = fs.existsSync(path.join(avdHome(), AVD + '.ini'));
    return {
      java: !!javaHome(),
      cmdline: fs.existsSync(t.sdkmanager),
      emulator: fs.existsSync(t.emulator),
      adb: fs.existsSync(t.adb),
      image: fs.existsSync(path.join(sdkRoot(), 'system-images', `android-${API}`, 'google_apis', imageAbi())),
      avd,
      ready: !!javaHome() && fs.existsSync(t.emulator) && fs.existsSync(t.adb) && avd,
      sdkRoot: sdkRoot(),
      freeGB: freeSpaceGB(base()),
    };
  }
  function freeSpaceGB(dir) {
    try { fs.mkdirSync(dir, { recursive: true }); const s = fs.statfsSync(dir); return Math.round((s.bavail * s.bsize) / 1e9); } catch { return null; }
  }

  async function fetchTo(url, file, label) {
    const resp = await net.fetch(url);
    if (!resp.ok) throw new Error(label + ' download failed: HTTP ' + resp.status);
    const total = Number(resp.headers.get('content-length')) || 0;
    const tmp = file + '.part';
    const out = fs.createWriteStream(tmp);
    const reader = resp.body.getReader();
    let got = 0, last = -1;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
      const pct = total ? Math.floor((got / total) * 100) : 0;
      if (pct !== last && pct % 10 === 0) { last = pct; send(`  ${label} ${pct}%  (${Math.round(got / 1048576)} MB)\n`); }
    }
    await new Promise((r) => out.end(r));
    fs.renameSync(tmp, file);
  }
  function unpack(archive, dest) {
    fs.mkdirSync(dest, { recursive: true });
    const zip = /\.zip$/i.test(archive);
    const [cmd, args] = zip && process.platform === 'linux' ? ['unzip', ['-q', '-o', archive, '-d', dest]] : ['tar', ['-xf', archive, '-C', dest]];
    return new Promise((res, rej) => {
      const p = spawn(cmd, args, { windowsHide: true });
      p.on('error', rej);
      p.on('close', (c) => (c === 0 ? res() : rej(new Error('Unpacking failed (code ' + c + ')'))));
    });
  }
  // Runs an SDK tool. `answers` is typed into it (for licence questions).
  function tool(file, args, answers, quiet) {
    const name = path.basename(file).replace(/\.bat$/i, '');
    if (name === 'sdkmanager' || name === 'avdmanager') { const j = javaTool(name); file = j.file; args = [...j.pre, ...args]; }
    return new Promise((res, rej) => {
      const p = spawn(file, args, { env: env(), windowsHide: true });
      let tail = '';
      const progress = {};
      const onData = (d) => {
        const s = d.toString();
        tail = (tail + s).slice(-2000);
        // sdkmanager draws progress bars with \r; only pass on whole, useful lines
        if (quiet) return;
        for (const line of s.split(/\r?\n|\r/)) {
          const l = line.replace(/\[[= ]*\]?/g, ' ').replace(/\s+/g, ' ').trim();
          if (!l || /^Picked up |^Loading (package|local)|^Fetch remote|^Computing updates|^\]/.test(l)) continue;
          // sdkmanager prints progress as "45% Downloading x": show each step once per 10%
          const m = l.match(/^\]?\s*(\d+)%\s+(.*)$/);
          if (m) {
            const key = m[2].replace(/\.{3}$/, ''), pct = Math.floor(+m[1] / 10) * 10;
            // unzipping prints one line per file: show it once per package
            if (/^Unzipping/i.test(key)) { if (!progress.__unzip) { progress.__unzip = true; send('  Unzipping…\n'); } continue; }
            if (/^Downloading/i.test(key)) progress.__unzip = false;
            if (progress[key] === pct) continue;
            progress[key] = pct;
            send(`  ${key} ${pct}%\n`);
            continue;
          }
          send('  ' + l + '\n');
        }
      };
      p.stdout.on('data', onData); p.stderr.on('data', onData);
      if (answers) { p.stdin.write(answers); }
      p.stdin.end();
      p.on('error', rej);
      p.on('close', (c) => (c === 0 ? res(tail) : rej(new Error(name + ' failed (code ' + c + '): ' + tail.trim().split('\n').pop()))));
    });
  }

  let installing = false;
  async function install(opts = {}) {
    if (installing) throw new Error('Already installing.');
    installing = true;
    try {
      const st = status();
      if (st.freeGB !== null && st.freeGB < 8) throw new Error(`Not enough free disk space: ${st.freeGB} GB free, about 8 GB needed.`);
      fs.mkdirSync(base(), { recursive: true });
      // 1) Java 17 (the Android tools need it)
      if (!st.java) {
        const osName = { win32: 'windows', darwin: 'mac', linux: 'linux' }[process.platform];
        const arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
        const file = path.join(base(), WIN ? 'jdk.zip' : 'jdk.tar.gz');
        send('Step 1/4 · Downloading Java 17 (≈190 MB)…\n');
        await fetchTo(`https://api.adoptium.net/v3/binary/latest/17/ga/${osName}/${arch}/jdk/hotspot/normal/eclipse`, file, 'Java');
        send('  Unpacking Java…\n');
        fs.rmSync(jdkRoot(), { recursive: true, force: true });
        await unpack(file, jdkRoot());
        fs.rmSync(file, { force: true });
        if (!javaHome()) throw new Error('Java was downloaded but could not be found after unpacking.');
      }
      // 2) Android command-line tools
      if (!st.cmdline) {
        const osName = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
        const file = path.join(base(), 'cmdline-tools.zip');
        send('Step 2/4 · Downloading Android command-line tools (≈150 MB)…\n');
        await fetchTo(`https://dl.google.com/android/repository/commandlinetools-${osName}-${CMDLINE_BUILD}_latest.zip`, file, 'Android tools');
        const tmp = path.join(base(), 'cmdline-tmp');
        fs.rmSync(tmp, { recursive: true, force: true });
        await unpack(file, tmp);
        const dest = path.join(sdkRoot(), 'cmdline-tools', 'latest');
        fs.rmSync(dest, { recursive: true, force: true });
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.renameSync(path.join(tmp, 'cmdline-tools'), dest);
        fs.rmSync(tmp, { recursive: true, force: true });
        fs.rmSync(file, { force: true });
        if (!WIN) for (const f of fs.readdirSync(path.join(dest, 'bin'))) fs.chmodSync(path.join(dest, 'bin', f), 0o755);
      }
      // 3) SDK packages: emulator, adb, Android system image (+ what Flutter needs to build an APK)
      send('Step 3/4 · Downloading the Android emulator and Android ' + API + ' (≈2 GB, this takes a while)…\n');
      const t = tools();
      send('  Accepting the Android SDK licences…\n');
      await tool(t.sdkmanager, ['--sdk_root=' + sdkRoot(), '--licenses'], 'y\n'.repeat(30), true);
      const pkgs = ['platform-tools', 'emulator', imagePkg(), `platforms;android-${API}`, 'build-tools;35.0.0'];
      await tool(t.sdkmanager, ['--sdk_root=' + sdkRoot(), ...pkgs], 'y\n'.repeat(10));
      // 4) A virtual phone
      send('Step 4/4 · Creating the virtual phone "' + AVD + '"…\n');
      fs.mkdirSync(avdHome(), { recursive: true });
      await tool(t.avdmanager, ['create', 'avd', '-n', AVD, '-k', imagePkg(), '-d', 'pixel_7', '--force'], 'no\n');
      const cfg = path.join(avdHome(), AVD + '.avd', 'config.ini');
      if (fs.existsSync(cfg)) {
        let c = fs.readFileSync(cfg, 'utf8');
        const set = (k, v) => { c = new RegExp('^' + k.replace(/\./g, '\\.') + '=', 'm').test(c) ? c.replace(new RegExp('^' + k.replace(/\./g, '\\.') + '=.*$', 'm'), k + '=' + v) : c + '\n' + k + '=' + v; };
        set('hw.keyboard', 'yes'); set('hw.gpu.enabled', 'yes'); set('hw.gpu.mode', 'auto'); set('hw.ramSize', String(opts.ramMB || 2048)); set('showDeviceFrame', 'yes');
        fs.writeFileSync(cfg, c);
      }
      send('✓ Android emulator is installed.\n');
      return status();
    } finally { installing = false; }
  }

  // ---- running
  let emu = null;
  function adb(args, timeoutMs = 60000) {
    return new Promise((res) => {
      const p = spawn(tools().adb, args, { env: env(), windowsHide: true });
      let out = '';
      const timer = setTimeout(() => p.kill(), timeoutMs);
      p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
      p.on('error', (e) => { clearTimeout(timer); res({ code: -1, out: e.message }); });
      p.on('close', (c) => { clearTimeout(timer); res({ code: c, out: out.trim() }); });
    });
  }
  async function devices() {
    if (!fs.existsSync(tools().adb)) return [];
    const r = await adb(['devices', '-l'], 15000);
    return r.out.split('\n').slice(1).map((l) => l.trim()).filter((l) => /\sdevice\b/.test(l)).map((l) => {
      const id = l.split(/\s+/)[0];
      const model = (l.match(/model:(\S+)/) || [])[1] || id;
      return { id, model: model.replace(/_/g, ' '), emulator: id.startsWith('emulator-') };
    });
  }
  async function start(opts = {}) {
    const st = status();
    if (!st.ready) throw new Error('Install the Android emulator first.');
    if ((await devices()).some((d) => d.emulator)) { send('The emulator is already running.\n'); return { ok: true, already: true }; }
    const gpuFile = path.join(base(), 'emulator-gpu.txt');
    let gpu = 'auto'; try { gpu = fs.readFileSync(gpuFile, 'utf8').trim() || 'auto'; } catch {}
    if (opts.gpu) gpu = opts.gpu;
    const args = ['-avd', AVD, '-no-boot-anim', '-netdelay', 'none', '-netspeed', 'full', '-gpu', gpu];
    if (opts.system) args.push('-sysdir', opts.system, '-wipe-data'); // a custom Android OS build
    if (opts.cold) args.push('-no-snapshot-load');
    send('Starting the Android emulator' + (gpu !== 'auto' ? ' (software graphics, the first start can take a few minutes)' : '') + '…\n');
    const started = Date.now();
    emu = spawn(tools().emulator, args, { env: env(), windowsHide: true, detached: !WIN });
    if (WIN) keepWindowOnScreen();
    let tail = '';
    const onData = (d) => {
      const s = d.toString(); tail = (tail + s).slice(-3000);
      for (const line of s.split(/\r?\n/)) if (/ERROR|WARNING.*(accel|HAXM|WHPX|KVM|hypervisor)|FATAL/i.test(line)) send('  ' + line.trim() + '\n');
    };
    emu.stdout.on('data', onData); emu.stderr.on('data', onData);
    const accelErr = () => /requires hardware acceleration|WHPX is not|HAXM is not|KVM is not|accel.*(not (installed|usable|available))|hypervisor.*(not|disabled)/i.test(tail);
    emu.on('close', (c) => {
      send('Emulator closed' + (c ? ' (code ' + c + ')' : '') + '.\n');
      if (c && accelErr()) send(accelHelp());
      emu = null;
    });
    // wait until Android has finished booting
    const t0 = Date.now();
    for (;;) {
      if (!emu) {
        // a crash in the graphics driver (common with some Intel graphics): try once more with software graphics
        if (!accelErr() && gpu === 'auto' && !opts.retried) {
          send('The emulator crashed in the graphics driver. Trying again with software graphics…\n');
          try { fs.writeFileSync(gpuFile, 'swiftshader_indirect'); } catch {}
          return start({ ...opts, gpu: 'swiftshader_indirect', retried: true });
        }
        throw new Error('The emulator stopped while starting.' + (accelErr() ? ' ' + accelHelp() : ''));
      }
      if (Date.now() - t0 > 12 * 60 * 1000) throw new Error('The emulator took too long to start.');
      const r = await adb(['-e', 'shell', 'getprop', 'sys.boot_completed'], 10000);
      if (r.out.trim() === '1') break;
      await new Promise((res) => setTimeout(res, 3000));
    }
    await adb(['-e', 'shell', 'input', 'keyevent', '82'], 10000); // unlock
    send('✓ Android is running.\n');
    return { ok: true };
  }
  // checks the emulator window a few times while it starts and moves it onto the screen if needed
  function keepWindowOnScreen() {
    const file = path.join(os.tmpdir(), 'nova-emu-window.ps1');
    try { fs.writeFileSync(file, FIX_WINDOW_PS); } catch { return; }
    let n = 0, done = false;
    const tick = () => {
      if (!emu || done || n++ > 30) return;
      const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true });
      let out = ''; p.stdout.on('data', (d) => (out += d));
      p.on('close', () => {
        if (/fixed=[1-9]/.test(out)) { send('Moved the emulator window back onto your screen.\n'); done = n > 6; }
        setTimeout(tick, n < 10 ? 3000 : 10000);
      });
      p.on('error', () => {});
    };
    setTimeout(tick, 4000);
  }
  function accelHelp() {
    if (WIN) return 'Tip: the emulator needs virtualization. Turn on "Windows Hypervisor Platform" (Start → "Turn Windows features on or off"), and make sure virtualization (Intel VT-x / AMD-V) is on in the BIOS, then restart.\n';
    if (process.platform === 'linux') return 'Tip: the emulator needs KVM. Run: sudo apt install qemu-kvm && sudo adduser $USER kvm, then log out and in.\n';
    return 'Tip: the emulator needs a Mac with hardware virtualization.\n';
  }
  async function stop() {
    await adb(['-e', 'emu', 'kill'], 15000);
    if (emu) { try { emu.kill(); } catch {} emu = null; }
    return { ok: true };
  }
  async function target(serial) {
    const list = await devices();
    if (serial) return list.find((d) => d.id === serial) ? serial : null;
    const d = list.find((x) => x.emulator) || list[0];
    return d ? d.id : null;
  }
  async function installApk(file, pkg, serial) {
    const s = await target(serial);
    if (!s) throw new Error('No Android phone or emulator is running.');
    if (!fs.existsSync(file)) throw new Error('APK not found: ' + file);
    send('Installing ' + path.basename(file) + ' on ' + s + '…\n');
    const before = new Set((await adb(['-s', s, 'shell', 'pm', 'list', 'packages', '-3'])).out.split('\n').map((l) => l.trim()));
    const r = await adb(['-s', s, 'install', '-r', '-t', '-d', file], 180000);
    if (!/Success/.test(r.out)) throw new Error('Install failed: ' + r.out.split('\n').pop());
    if (!pkg) {
      const after = (await adb(['-s', s, 'shell', 'pm', 'list', 'packages', '-3'])).out.split('\n').map((l) => l.trim());
      const added = after.find((l) => !before.has(l));
      if (added) pkg = added.replace(/^package:/, '');
    }
    if (pkg) {
      await adb(['-s', s, 'shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1'], 20000);
      send('✓ Opened ' + pkg + '.\n');
    } else send('✓ Installed. Open it from the app list on the phone.\n');
    return { ok: true, pkg };
  }
  // Opens a page from Nova's preview server inside the emulator. 10.0.2.2 is the computer, seen from the emulator.
  async function openUrl(url, serial) {
    const s = await target(serial);
    if (!s) throw new Error('No Android phone or emulator is running.');
    let u = url;
    if (s.startsWith('emulator-')) u = url.replace(/\/\/(127\.0\.0\.1|localhost)(?=[:/])/, '//10.0.2.2');
    else { const port = (url.match(/:(\d+)\//) || [])[1]; if (port) await adb(['-s', s, 'reverse', 'tcp:' + port, 'tcp:' + port]); }
    await adb(['-s', s, 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', JSON.stringify(u).slice(1, -1)], 20000);
    return { ok: true, url: u };
  }
  async function screenshot(serial) {
    const s = await target(serial);
    if (!s) throw new Error('No Android phone or emulator is running.');
    const file = path.join(os.homedir(), 'Pictures', 'Nova-Android-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.png');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await new Promise((res, rej) => {
      const p = spawn(tools().adb, ['-s', s, 'exec-out', 'screencap', '-p'], { env: env(), windowsHide: true });
      const out = fs.createWriteStream(file);
      p.stdout.pipe(out);
      p.on('error', rej); p.on('close', (c) => (c === 0 ? res() : rej(new Error('Screenshot failed'))));
    });
    return { ok: true, file };
  }
  // Newest .apk inside a project (cloud builds and Flutter builds both land under build/)
  function findApk(dir) {
    let best = null;
    const walk = (d, depth) => {
      if (depth > 6) return;
      let items = []; try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const it of items) {
        if (it.name === 'node_modules' || it.name === '.git') continue;
        const p = path.join(d, it.name);
        if (it.isDirectory()) walk(p, depth + 1);
        else if (/\.apk$/i.test(it.name)) { const m = fs.statSync(p).mtimeMs; if (!best || m > best.m) best = { p, m }; }
      }
    };
    walk(path.join(dir, 'build'), 0);
    return best ? best.p : null;
  }

  const wrap = (fn) => async (_e, ...a) => { try { return await fn(...a); } catch (err) { send('✗ ' + err.message + '\n'); return { error: err.message }; } };
  ipcMain.handle('android:status', () => status());
  ipcMain.handle('android:install', wrap((o) => install(o)));
  ipcMain.handle('android:start', wrap((o) => start(o)));
  ipcMain.handle('android:stop', wrap(() => stop()));
  ipcMain.handle('android:devices', wrap(() => devices()));
  ipcMain.handle('android:installApk', wrap((f, pkg, s) => installApk(f, pkg, s)));
  ipcMain.handle('android:openUrl', wrap((u, s) => openUrl(u, s)));
  ipcMain.handle('android:screenshot', wrap((s) => screenshot(s)));
  ipcMain.handle('android:findApk', (_e, dir) => findApk(dir));

  return { patchEnv, status, start, stop, sdkRoot, env, send };
};
