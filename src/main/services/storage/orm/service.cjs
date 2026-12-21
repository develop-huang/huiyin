/** Shared by Electron IPC and the local development HTTP bridge. */
function createOrmStorage({ database, source }) {
  let ready = false;
  const deletedIds = new Set();
  let writes = Promise.resolve();
  const queue = work => { const result = writes.then(work); writes = result.catch(() => {}); return result; };
  const handlers = {
    initialize: args => {
      if (args.length !== 1 || !Array.isArray(args[0])) throw new Error('invalid');
      return queue(() => { const result = database.initialize(args[0], source); ready = true; return result; });
    },
    // Connecting reads SQLite directly; it never imports a browser snapshot.
    readMeetings: args => {
      if (args.length) throw new Error('invalid');
      return queue(() => { const result = database.readMeetings(); ready = true; return result; });
    },
    getPreferences: args => {
      if (args.length) throw new Error('invalid');
      return queue(() => ({colorMode: database.getSetting('ui.colorMode') === 'dark' ? 'dark' : 'light'}));
    },
    savePreferences: args => {
      const input = args[0];
      if (args.length !== 1 || !input || !['light','dark'].includes(input.colorMode) || Object.keys(input).some(key => key !== 'colorMode')) throw new Error('invalid');
      return queue(() => { database.setSetting('ui.colorMode', input.colorMode); return {colorMode: input.colorMode}; });
    },
    saveMeetings: args => { if (!ready || args.length !== 1) throw new Error('not ready'); return queue(() => database.saveMeetings(Array.isArray(args[0]) ? args[0].filter(item => !deletedIds.has(item?.id)) : args[0])); },
    deleteMeeting: args => { if (!ready || args.length !== 1 || typeof args[0] !== 'string' || !args[0].trim() || args[0].length > 200) throw new Error('invalid'); return queue(() => { database.deleteMeeting(args[0]); deletedIds.add(args[0]); return true; }); },
    getSummary: args => { if (!ready || args.length !== 1) throw new Error('not ready'); return queue(() => database.getSummary(args[0])); },
    saveSummary: args => { if (!ready || args.length !== 2) throw new Error('not ready'); return queue(() => database.saveSummary(args[0], args[1])); },
    listConversations: args => { if (!ready || args.length) throw new Error('not ready'); return queue(() => database.listConversations()); },
    createConversation: args => { if (!ready || args.length !== 1) throw new Error('not ready'); return queue(() => { database.createConversation(args[0]); return true; }); },
    appendMessage: args => { if (!ready || args.length !== 1) throw new Error('not ready'); return queue(() => { database.appendMessage(args[0]); return true; }); },
  };
  return Object.fromEntries(Object.entries(handlers).map(([name, handler]) => [name, (...args) => handler(args)]));
}
module.exports = { createOrmStorage };
