const path = require('node:path');

/** Give the embedded assistant its own home while retaining Windows OS services. */
function createAgentEnvironment({home,key,platform=process.platform,env=process.env}) {
  const result = {PATH:env.PATH || env.Path || '',HOME:home,OPENAI_API_KEY:key};
  if (platform === 'win32') {
    for (const name of ['SystemRoot','WINDIR','TEMP','TMP']) {
      const value = Object.entries(env).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
      if (value) result[name] = value;
    }
    result.USERPROFILE = home;
    result.APPDATA = path.win32.join(home,'AppData','Roaming');
    result.LOCALAPPDATA = path.win32.join(home,'AppData','Local');
  }
  return result;
}
module.exports = {createAgentEnvironment};
