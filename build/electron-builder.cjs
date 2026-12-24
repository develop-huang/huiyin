module.exports = {
  appId: 'com.huang.huiyin',
  productName: 'Huiyin',
  directories: { output: 'dist-electron', buildResources: 'assets' },
  // MCP and the bundled Codex executable run as ordinary processes. Keeping
  // resources as files avoids special executable paths inside an ASAR archive.
  asar: false,
  files: ['dist/**/*', 'src/main/**/*', 'assets/huiyin-icon.png', 'package.json'],
  extraResources: [{from:'build/runtime/huiyin-asr',to:'runtime/huiyin-asr',filter:['**/*']}],
  win: { target: [{target:'nsis',arch:['x64']}], executableName:'huiyin', icon:'assets/huiyin-icon.png', signExecutable:false },
  nsis: { oneClick:false, perMachine:false, allowToChangeInstallationDirectory:true, createDesktopShortcut:true, shortcutName:'会音 Huiyin', runAfterFinish:false, deleteAppDataOnUninstall:false },
  artifactName: 'Huiyin-${version}-windows-${arch}-setup.${ext}',
  npmRebuild: true,
};
