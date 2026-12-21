const PUBLIC_CHANNELS = new Set([
  ...['status','choose','download','use','cancel','save'].map(name => `huiyin:models:${name}`),
  ...['status','models','save','ask','cancel'].map(name => `huiyin:agent:${name}`),
  ...['status','preview'].map(name => `huiyin:speech:${name}`),
  ...['runtime-info','start','push','stop'].map(name => `huiyin:transcription:${name}`),
]);

/** Both transports call the exact same handlers and share their runtime state. */
function createBackend({ ipcMain, getEvent }) {
  const handlers = new Map();
  const has = channel => PUBLIC_CHANNELS.has(channel) && handlers.has(channel);
  return {
    ipcMain: {
      handle(channel, handler) { ipcMain.handle(channel, handler); handlers.set(channel, handler); },
      removeHandler(channel) { handlers.delete(channel); ipcMain.removeHandler(channel); },
    },
    has,
    async invoke(channel, args, sendProgress) {
      if (!has(channel) || !Array.isArray(args)) throw new Error('Unknown backend operation');
      return handlers.get(channel)({ ...getEvent(), sendProgress }, ...args);
    },
  };
}
module.exports = { createBackend };
