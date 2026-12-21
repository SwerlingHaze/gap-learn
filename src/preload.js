'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('gl', {
  // 主界面
  getState: invoke('state:get'),
  addDeck: invoke('deck:add'),
  updateDeck: invoke('deck:update'),
  deleteDeck: invoke('deck:delete'),
  addCards: invoke('card:add'),
  updateCard: invoke('card:update'),
  deleteCard: invoke('card:delete'),
  updateSettings: invoke('settings:update'),
  popupNow: invoke('popup:now'),
  popupCard: invoke('popup:card'),
  openQuickAdd: invoke('quick:open'),
  setPause: invoke('pause:set'),
  resetModel: invoke('model:reset'),
  openFile: invoke('file:open'),
  exportData: invoke('data:export'),
  openDataDir: invoke('data:openDir'),
  onStateChanged: (fn) => ipcRenderer.on('state:changed', () => fn()),
  onThemeChanged: (fn) => ipcRenderer.on('theme:changed', (_e, t) => fn(t)),

  // AI 与智能导入
  aiPresets: invoke('ai:presets'),
  aiDetectOllama: invoke('ai:detectOllama'),
  aiTest: invoke('ai:test'),
  importPickFiles: invoke('import:pickFiles'),
  importParse: invoke('import:parse'),
  importCommit: invoke('import:commit'),
  onImportProgress: (fn) => ipcRenderer.on('import:progress', (_e, info) => fn(info)),
  getFilePath: (file) => (webUtils && webUtils.getPathForFile ? webUtils.getPathForFile(file) : file.path || ''),

  // 弹窗
  onPopupShow: (fn) => ipcRenderer.on('popup:show', (_e, p) => fn(p)),
  onPopupEmpty: (fn) => ipcRenderer.on('popup:empty', (_e, p) => fn(p)),
  onPopupHide: (fn) => ipcRenderer.on('popup:hide', () => fn()),
  engage: () => ipcRenderer.send('popup:engage'),
  resize: (h) => ipcRenderer.send('popup:resize', h),
  rate: invoke('popup:rate'),
  undo: invoke('popup:undo'),
  close: (outcome) => ipcRenderer.send('popup:close', outcome),
  more: () => ipcRenderer.send('popup:more'),

  // 快速添加
  quickInit: invoke('quick:init'),
  quickDecks: invoke('quick:decks'),
  quickAdd: invoke('quick:add'),
  quickLastDeck: invoke('quick:lastDeck'),
  onQuickText: (fn) => ipcRenderer.on('quick:text', (_e, t) => fn(t)),
  quickClose: () => ipcRenderer.send('quick:close'),
});
