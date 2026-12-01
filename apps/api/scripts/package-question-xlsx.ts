/** Export text-preserving Excel alternatives, safe for the existing production XLSX reader. */
import ExcelJS from 'exceljs';
import AdmZip from 'adm-zip';
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { Readable } from 'stream';
async function main() {
  const dir = resolve(process.argv[2]);
  mkdirSync(join(dir, 'xlsx'), { recursive: true });
  const results = [];
  for (const file of readdirSync(join(dir, 'bulk')).filter(f => f.endsWith('.csv')).sort()) {
    const wb = new ExcelJS.Workbook();
    const sheet = await wb.csv.read(Readable.from([readFileSync(join(dir, 'bulk', file), 'utf8').replace(/^\uFEFF/, '')]), { map: (value: string) => value });
    sheet.name = 'Questions';
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.getRow(1).font = { bold: true };
    const name = file.replace(/\.csv$/, '.xlsx');
    const archive = new AdmZip(Buffer.from(await wb.xlsx.writeBuffer()));
    // XML normalizes literal CR bytes to LF. A character reference preserves CR.
    for (const entry of archive.getEntries()) {
      if (!entry.entryName.endsWith('.xml')) continue;
      const xml = entry.getData().toString('utf8');
      if (xml.includes('\r')) archive.updateFile(entry.entryName, Buffer.from(xml.replace(/\r/g, '&#13;')));
    }
    writeFileSync(join(dir, 'xlsx', name), archive.toBuffer());
    results.push({ file: 'xlsx/' + name, rows: sheet.rowCount - 1, imagesZip: file.startsWith('with-images') ? 'bulk/' + file.replace(/\.csv$/, '.zip') : null });
  }
  writeFileSync(join(dir, 'xlsx-batches.json'), JSON.stringify(results, null, 2) + '\n');
  console.log(`Created ${results.length} Excel files with every content cell stored as text.`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
