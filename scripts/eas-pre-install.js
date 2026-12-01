// EAS runs this before it installs packages (package.json "eas-build-pre-install").
// Only for the Meta glasses test build (FERN_GLASSES=1): adds the glasses package on the build server.
// Normal builds do nothing here, so their package list and lockfile stay exactly as committed.
const { execSync } = require('child_process');
if (process.env.FERN_GLASSES === '1') {
  console.log('[glasses] adding @chrisgocode/expo-meta-wearables-dat@2.2.0 for the glasses test build');
  execSync('npm install --no-audit --no-fund --save-exact @chrisgocode/expo-meta-wearables-dat@2.2.0', { stdio: 'inherit' });
} else {
  console.log('[glasses] normal build, nothing to add');
}
