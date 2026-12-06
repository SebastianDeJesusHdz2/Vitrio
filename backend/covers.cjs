const fs = require('node:fs/promises');
const path = require('node:path');

const coverName = (name) => typeof name === 'string' && /^[a-f0-9]{32}-\d{1,20}-\d{1,10}\.jpg$/i.test(name) ? name.toLowerCase() : '';

async function copyCovers(exportPath, destination, games, isCurrent) {
  const names = [...new Set(games.map((game) => coverName(game?.cover)).filter(Boolean))];
  if (!names.length) return;
  const source = path.join(path.dirname(exportPath),'covers');
  if (!(await fs.lstat(source).catch(() => null))?.isDirectory()) return;
  await fs.mkdir(destination,{recursive:true});
  for (let index = 0; index < names.length && isCurrent(); index += 12) {
    await Promise.all(names.slice(index,index+12).map(async (name) => {
      const output = path.join(destination,name);
      if (await fs.stat(output).catch(() => null)) return;
      const input = path.join(source,name);
      const stat = await fs.lstat(input).catch(() => null);
      if (!stat?.isFile() || stat.size > 512 * 1024) return;
      const bytes = await fs.readFile(input).catch(() => null);
      if (bytes?.[0] === 0xff && bytes[1] === 0xd8 && bytes.length <= 512 * 1024) {
        await fs.writeFile(output,bytes,{flag:'wx',mode:0o600}).catch((err) => {
          if (err.code !== 'EEXIST') throw err;
        });
      }
    }));
  }
}

module.exports = { coverName, copyCovers };
