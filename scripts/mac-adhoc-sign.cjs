const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') {
    return;
  }

  // When paid Apple Developer credentials are provided, electron-builder handles real signing & notarization.
  if (process.env.CSC_LINK && process.env.CSC_LINK.trim().length > 0) {
    console.log('[afterPack] CSC_LINK detected; skipping ad-hoc signature so real Developer ID signing runs.');
    return;
  }

  const appName = `${context.packager.appInfo.productFilename}.app`;
  const appPath = path.join(context.appOutDir, appName);
  console.log(`[afterPack] Applying ad-hoc codesign to unsigned macOS app (${context.arch}): ${appPath}`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
};
