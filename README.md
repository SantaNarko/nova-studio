# Nova Studio

**Build apps for iPhone, Android, Windows, Linux, Mac and the web. Runs on Windows, Mac and Linux.**

Nova Studio is a glassy, friendly app studio. Write code or build screens by dragging blocks, see the result live on a phone preview, and turn it into a real app with one click.

**[⬇ Download Nova Studio](https://github.com/Vakajank-cy/nova-studio/releases/latest)** for Windows, Mac or Linux

## Features

- **Code tutor** (new in 1.2): a patient teacher next to your code, in English or Lithuanian. Select code and press **Explain**, let it **Find bugs**, or **Explain the error** from the terminal. Ask anything in the chat, and put suggested code into the editor with one click. **Lessons** in HTML & CSS, JavaScript, Python and Dart & Flutter explain one idea, give you a small exercise and check your work with hints, not answers. It uses Google Gemini with your own free API key (from aistudio.google.com), kept encrypted on your computer. Open it with the graduation-cap button or `Ctrl+Shift+T`.
- **Split screen**: two files side by side in one window – for example `index.html` on the left and `style.css` on the right. Press `Ctrl+\`, click the split button, or drag a tab to the right half.
- **Code editor**: the same editor engine as VS Code, with Emmet (`ul>li*3` + Tab), ready-made snippets, search in all files, `Ctrl+P` to open files and `Ctrl+Shift+P` for all commands.
- **Visual designer**: drag headings, buttons, cards, counters, switches, sliders, to-do lists and a tab bar onto a phone. Build several screens, use templates (login, profile, list, settings) and buttons that open other screens. No code needed.
- **Live preview**: iPhone, Android, tablet and desktop sizes. **Inspect** jumps from anything in the preview to its code.
- **Preview on your phone**: scan a QR code on the same Wi-Fi. The page updates every time you save.
- **Builds**
  - Windows `.exe` with your own icon
  - Linux and Mac apps, made on any of the three systems
  - iPhone `.ipa` and Android `.apk`, built for free on GitHub's cloud machines
  - Website ready to upload
- **Git**: save versions, see what changed, go back in time, upload to GitHub.
- **Publish to GitHub**: share a project and make a release people can download.
- **Make it yours**: glass, dark or light theme, any accent colour, window buttons left (Mac) or right (Windows), interface size, and more.
- **Flutter**: one-click install, then build Flutter apps too.
- **Android emulator**: one click installs a real Android 15 phone on your screen (about 5 GB). Open your website on it, install your `.apk`, take screenshots. Flutter apps run on it, and Flutter `.apk` builds work on your own computer. A phone plugged in with USB debugging works too.
- **Android OS projects**: make your own Android system (AOSP) – name, version, brand, phone model, language, time zone, accent colour, wallpaper, boot animation and preinstalled apps – then build it and run it in the emulator. Needs Linux (on Windows: WSL with Ubuntu), 16 GB RAM or more (32–64 GB recommended) and 300–400 GB free space; the first build takes hours. Nova checks your computer first and tells you what is missing.

## Install

Get the file for your computer from [Releases](https://github.com/Vakajank-cy/nova-studio/releases/latest).

| Computer | File |
|---|---|
| Windows 10 / 11 | `Nova.Studio.Setup.x.y.z.exe` |
| Mac with Apple chip (M1, M2, M3, M4…) | `Nova-Studio-x.y.z-mac-arm64.dmg` |
| Mac with Intel chip, macOS 11 or newer | `Nova-Studio-x.y.z-mac-x64.dmg` |
| Older Intel Mac: macOS 10.13 High Sierra, 10.14, 10.15 | `Nova-Studio-x.y.z-mac-legacy-x64.dmg` |
| Linux (any) | `Nova-Studio-x.y.z-x86_64.AppImage` |
| Ubuntu, Debian, Mint, Zorin, Pop!_OS | `nova-studio_x.y.z_amd64.deb` (or the AppImage) |

The **Source code** files on the release page are added by GitHub automatically; you don't need them to use Nova Studio.

### Windows
1. Run `Nova.Studio.Setup.x.y.z.exe`. If Windows shows "Windows protected your PC", choose **More info → Run anyway** (the installer is not code-signed yet).
2. Nova Studio appears on your Desktop and in the Start menu.

### Mac (macOS 10.13 High Sierra or newer)
Not sure which file? Apple menu → **About This Mac**: "Chip: Apple M…" → `mac-arm64`; "Processor: Intel" with macOS 11 or newer → `mac-x64`; macOS 10.13, 10.14 or 10.15 → `mac-legacy-x64`.

The legacy version uses an older engine (Electron 26), because newer ones no longer run on these macOS versions. It does the same things, but that engine no longer gets security updates, so use the normal version if your Mac can run it. Flutter needs a newer macOS; cloud builds for iPhone and Android work on any Mac.
1. Open the `.dmg` and drag **Nova Studio** onto **Applications**.
2. Open Nova Studio from Applications. The first time, macOS may say it cannot check the app (Nova Studio is not signed by Apple yet):
   - macOS 14 or older: right-click Nova Studio → **Open** → **Open**.
   - macOS 15 or newer: try to open it once, then **System Settings → Privacy & Security → Open Anyway**.
3. Still blocked? In Terminal: `xattr -cr "/Applications/Nova Studio.app"`

### Linux
- **AppImage** (works on most Linux systems, like a Windows .exe): right-click the file → Properties → allow running as a program (or `chmod +x Nova-Studio-*.AppImage`), then double-click it.
  If it does not start, install FUSE 2 (`sudo apt install libfuse2`, called `libfuse2t64` on Ubuntu 24.04).
- **.deb**: double-click it, or run `sudo apt install ./nova-studio_x.y.z_amd64.deb`. Start it from the apps menu or with `nova-studio`.

### Cloud builds (iPhone and Android)

Press **Connect GitHub** in the bottom bar, create a token with the `repo` and `workflow` permissions, and paste it in. Nova Studio makes a private repository for each app and builds it on GitHub Actions.

- `.apk`: copy it to your Android phone and open it.
- `.ipa`: it is not signed by Apple. Install it with a sideloading tool (for example Sideloadly or AltStore) and your Apple ID.

## Build Nova Studio from source

You need Node.js 20+.

```bash
npm install
npm start                      # run in development
npx @electron/packager . "Nova Studio" --platform=win32 --arch=x64 --asar --extra-resource=assets/rcedit-x64.exe --ignore="^/(out|dist|installer\.nsi|assets/rcedit-x64\.exe)" --out=out
makensis installer.nsi         # makes dist/Nova Studio Setup x.y.z.exe
```

The Mac `.dmg` and Linux `.AppImage` / `.deb` are built automatically on GitHub's own Mac and Linux machines by [`.github/workflows/installers.yml`](.github/workflows/installers.yml) whenever the version in `package.json` changes (or by hand: **Actions → Mac and Linux installers → Run workflow**).

`assets/rcedit-x64.exe` (from [electron/rcedit](https://github.com/electron/rcedit), MIT) is needed to put icons on built `.exe` files.

## Made with

[Electron](https://www.electronjs.org/) · [Monaco Editor](https://microsoft.github.io/monaco-editor/) · [emmet-monaco-es](https://github.com/troy351/emmet-monaco-es) · [node-qrcode](https://github.com/soldair/node-qrcode) · [Capacitor](https://capacitorjs.com/) (cloud builds) · [NSIS](https://nsis.sourceforge.io/)

---

Made by **Vakaris Jonas Jankauskas**.

## Changes

### 1.2.3
- Android emulator: if the emulator crashes in the graphics driver (this happens with some Intel graphics), Nova starts it again with software graphics and remembers that for next time.
- The emulator window is moved back onto the screen without being resized, so the phone screen no longer stays black.
- The "turn on virtualization" tip only shows when virtualization really is the problem.
- Nova looks for updates every time it starts.

### 1.2.2
- Tutor: works with new Gemini API keys. Google no longer gives new keys the older models, so Nova now asks Google which models your key can use and picks the best one.
- Android emulator: if its window opens above or beside the screen, Nova moves it back onto your screen (and makes it smaller if it is taller than the screen).

### 1.2.1
- The tutor button showed its icon twice. Fixed.

### 1.2.0
- New **Code tutor**: explain code, find bugs, explain errors, chat and step-by-step lessons with exercises it checks. Also in the editor's right-click menu and in `Ctrl+Shift+P`.

### 1.1.2
- Android emulator install no longer stops at the licence step on Windows (the Android tools now run straight through Java).

### 1.1.1
- Android emulator install works on Windows when the user folder or Nova's folder has a space in its name (found while testing on a real PC).

### 1.1.0
- Split screen: two files side by side (`Ctrl+\`, the split button, "Open to the side", or drag a tab). For `index.html` it opens your CSS automatically. Drag the line between them to resize, swap sides, and it is remembered with your project.
- Android emulator: one-click install (Java 17, Android SDK, emulator, Android 15, a Pixel-sized virtual phone). Run your website on Android, install `.apk` files, screenshots. Target **Android** + **Run** opens your site on the phone.
- New project type **Android OS**: your own Android with your name, wallpaper, boot animation, language and apps. Build it (Linux or WSL) and run it in the emulator.
- Flutter Android builds use Nova's Android SDK when it is installed.
- New high-quality glass: floating glass panels with lit edges, deeper blur, film grain and a soft light that follows the mouse. Turn it off in Settings ("High-quality glass") on slow computers.

### 1.0.2
- Nova Studio tells you when a new version is out (Settings → Updates, or **Check for updates** in Ctrl+Shift+P).
- Publish to GitHub remembers the repository, description and public setting for each project.
- Mac installers for older Intel Macs (macOS 10.13 High Sierra to 10.15).

### 1.0.1
- Nova Studio now installs on Mac (.dmg for Apple chip, Intel, and older Intel Macs from macOS 10.13 High Sierra) and Linux (.AppImage and .deb), not just Windows.
- Mac: app menu (Cmd+C / Cmd+V / Cmd+Q), Mac-style window buttons, finds Homebrew tools, Flutter for Apple chips.
- Mac and Linux: Stop ends everything a command started; the build target starts on your own system.
- Phone preview shows a real status bar (time, signal, battery); pages start below it, like Safari and Chrome on a phone. iOS builds match.
- Dialogs appear at once (they could stay invisible for seconds on some Windows PCs).
- New in-app question box for delete, unsaved changes, Git restore and publish (the Windows box could leave the keyboard stuck).
- Escape closes open windows.
- Emmet no longer shows error messages while typing HTML.
- Window buttons stay visible when the window is narrow or zoomed in.
- Only one Nova Studio window: opening it again brings the open one to the front.
- Terminal: `start app.exe` no longer keeps the terminal busy; Stop always frees it.
- Windows export no longer copies Nova's uninstaller into your app.
- Mac export uses your app name, ID, version and icon.
- The window title of exported apps is the app name.
- Game template: score is no longer hidden under the phone notch.
- Git: clear message when there is nothing new to save.


## Windows installer

The Windows installer is made with [Nova Setup](https://github.com/Vakajank-cy/nova-setup). It needs no administrator rights, replaces an older Nova Studio installation, and adds Nova Studio to **Settings → Apps** with an uninstaller. If Windows SmartScreen warns you, choose **More info → Run anyway**. See the [code signing policy](CODE_SIGNING.md).

## License

MIT - see [LICENSE](LICENSE), which also lists the open-source software Nova Studio is built on.
