const fs = require('node:fs');
const path = require('node:path');

if (process.env.EAS_BUILD_PLATFORM === 'android') {
  const source = process.env.GOOGLE_SERVICES_JSON;
  if (!source) {
    throw new Error('Set the GOOGLE_SERVICES_JSON EAS file variable for this build environment.');
  }
  const destination = path.join(__dirname, '..', 'android', 'app', 'google-services.json');
  if (path.resolve(source) !== path.resolve(destination)) fs.copyFileSync(source, destination);
  if (!fs.statSync(destination).isFile()) throw new Error('GOOGLE_SERVICES_JSON must point to a file.');
}
