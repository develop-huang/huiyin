const path = require('node:path');

/** One source of truth for data paths; explicit profiles also isolate release validation. */
function resolveAppPaths({home,userData,argv=process.argv,env=process.env,isPackaged=false}) {
  const argument = argv.find(value => value.startsWith('--profile-dir='));
  if (argument) {
    const profile = argument.slice('--profile-dir='.length);
    if (!path.isAbsolute(profile)) throw new Error('Profile directory must be an absolute path');
    return {userData:path.join(profile,'settings'),dataDir:path.join(profile,'meetings'),isolated:true};
  }
  return {
    userData: (!isPackaged && env.HUIYIN_USER_DATA_DIR) || userData,
    dataDir: (!isPackaged && env.HUIYIN_DATA_DIR) || path.join(home,'huiyin'),
    isolated: !isPackaged && !!env.HUIYIN_USER_DATA_DIR,
  };
}
module.exports = {resolveAppPaths};
