const { createWorker, OEM, PSM } = require('tesseract.js');
const { readFileSync, copyFileSync, mkdirSync } = require('node:fs');
const path = require('node:path');

async function run() {
  const langPath = path.join(__dirname, 'node_modules', '.ocr-data');
  if (process.argv.includes('--prepare')) {
    mkdirSync(langPath, { recursive: true });
    for (const code of ['eng', 'ben']) {
      const root = path.dirname(require.resolve('@tesseract.js-data/' + code));
      const file = code + '.traineddata.gz';
      copyFileSync(path.join(root, '4.0.0_best_int', file), path.join(langPath, file));
    }
    return;
  }
  const image = readFileSync(0);
  const worker = await createWorker('eng+ben', OEM.LSTM_ONLY, { langPath, cacheMethod: 'none' });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    const { data } = await worker.recognize(image);
    process.stdout.write(data.text.slice(0, 12000));
  } finally {
    await worker.terminate();
  }
}
run().catch(() => { process.exitCode = 1; });
