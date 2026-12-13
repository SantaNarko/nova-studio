const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nova', {
  win: {
    min: () => ipcRenderer.send('win:min'),
    max: () => ipcRenderer.send('win:max'),
    close: () => ipcRenderer.send('win:close'),
    onState: (cb) => ipcRenderer.on('win:state', (e, s) => cb(s))
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (s) => ipcRenderer.invoke('settings:set', s)
  },
  fs: {
    openFolder: () => ipcRenderer.invoke('fs:openFolder'),
    pickParent: () => ipcRenderer.invoke('fs:pickParent'),
    list: (d) => ipcRenderer.invoke('fs:list', d),
    read: (p) => ipcRenderer.invoke('fs:read', p),
    write: (p, t) => ipcRenderer.invoke('fs:write', p, t),
    exists: (p) => ipcRenderer.invoke('fs:exists', p),
    newFile: (p) => ipcRenderer.invoke('fs:newFile', p),
    newFolder: (p) => ipcRenderer.invoke('fs:newFolder', p),
    rename: (a, b) => ipcRenderer.invoke('fs:rename', a, b),
    trash: (p) => ipcRenderer.invoke('fs:trash', p),
    pickIcon: (dir) => ipcRenderer.invoke('fs:pickIcon', dir),
    pickImage: (dir) => ipcRenderer.invoke('fs:pickImage', dir),
    pickFiles: (dir) => ipcRenderer.invoke('fs:pickFiles', dir),
    reveal: (p) => ipcRenderer.send('fs:reveal', p),
    search: (root, q, o) => ipcRenderer.invoke('fs:search', root, q, o),
    allFiles: (root) => ipcRenderer.invoke('fs:allFiles', root)
  },
  copyText: (t) => ipcRenderer.send('clip:write', t),
  restart: () => ipcRenderer.send('app:restart'),
  checkUpdate: () => ipcRenderer.invoke('app:checkUpdate'),
  updateNow: () => ipcRenderer.invoke('updater:check'),
  git: (args, cwd) => ipcRenderer.invoke('git:run', args, cwd),
  tutor: {
    hasKey: () => ipcRenderer.invoke('tutor:hasKey'),
    setKey: (k) => ipcRenderer.invoke('tutor:setKey', k),
    clearKey: () => ipcRenderer.invoke('tutor:clearKey'),
    ask: (o) => ipcRenderer.invoke('tutor:ask', o)
  },
  gh: {
    status: () => ipcRenderer.invoke('gh:status'),
    setToken: (t) => ipcRenderer.invoke('gh:setToken', t),
    logout: () => ipcRenderer.invoke('gh:logout'),
    build: (o) => ipcRenderer.invoke('gh:build', o),
    cancel: () => ipcRenderer.invoke('gh:cancel'),
    publish: (o) => ipcRenderer.invoke('gh:publish', o)
  },
  onTask: (cb) => ipcRenderer.on('task:progress', (e, m) => cb(m)),
  project: { create: (k, parent, name) => ipcRenderer.invoke('project:create', k, parent, name) },
  proc: {
    run: (cmd, cwd) => ipcRenderer.invoke('proc:run', cmd, cwd),
    input: (id, t) => ipcRenderer.invoke('proc:input', id, t),
    kill: (id) => ipcRenderer.invoke('proc:kill', id),
    onData: (cb) => ipcRenderer.on('proc:data', (e, d) => cb(d))
  },
  preview: { root: (d) => ipcRenderer.invoke('preview:root', d), bump: () => ipcRenderer.send('preview:bump') },
  lan: { start: () => ipcRenderer.invoke('lan:start'), stop: () => ipcRenderer.invoke('lan:stop') },
  web: {
    run: (file, title) => ipcRenderer.invoke('web:run', file, title),
    exportApp: (dir, name, cfg) => ipcRenderer.invoke('web:exportApp', dir, name, cfg),
    exportWeb: (dir) => ipcRenderer.invoke('web:exportWeb', dir),
    exportArchive: (dir, name, platform, cfg) => ipcRenderer.invoke('web:exportArchive', dir, name, platform, cfg)
  },
  aosp: {
    check: () => ipcRenderer.invoke('os:check'),
    create: (parent, name) => ipcRenderer.invoke('os:create', parent, name),
    generate: (dir, assets) => ipcRenderer.invoke('os:generate', dir, assets),
    buildCommand: (dir) => ipcRenderer.invoke('os:buildCommand', dir),
    prepareImage: (dir) => ipcRenderer.invoke('os:prepareImage', dir),
    fix: (kind, ram) => ipcRenderer.invoke('os:fix', kind, ram),
    addApk: (dir, file) => ipcRenderer.invoke('os:addApk', dir, file),
    pickWallpaper: (dir) => ipcRenderer.invoke('os:pickWallpaper', dir),
    readImage: (dir, rel) => ipcRenderer.invoke('os:readImage', dir, rel),
    pickApks: () => ipcRenderer.invoke('os:pickApks')
  },
  android: {
    status: () => ipcRenderer.invoke('android:status'),
    install: (o) => ipcRenderer.invoke('android:install', o),
    start: (o) => ipcRenderer.invoke('android:start', o),
    stop: () => ipcRenderer.invoke('android:stop'),
    devices: () => ipcRenderer.invoke('android:devices'),
    installApk: (f, pkg, s) => ipcRenderer.invoke('android:installApk', f, pkg, s),
    openUrl: (u, s) => ipcRenderer.invoke('android:openUrl', u, s),
    screenshot: (s) => ipcRenderer.invoke('android:screenshot', s),
    findApk: (dir) => ipcRenderer.invoke('android:findApk', dir),
    onProgress: (cb) => ipcRenderer.on('android:progress', (e, m) => cb(m))
  },
  flutter: {
    install: () => ipcRenderer.invoke('flutter:install'),
    onProgress: (cb) => ipcRenderer.on('flutter:progress', (e, m) => cb(m))
  },
  tool: { check: (cmd) => ipcRenderer.invoke('tool:check', cmd) },
  openExternal: (u) => ipcRenderer.send('open:external', u),
  openPath: (p) => ipcRenderer.send('open:path', p)
});
