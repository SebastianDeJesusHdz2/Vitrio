const fs = require('node:fs/promises');
const path = require('node:path');
const { coverName } = require('./covers.cjs');

const scheme = 'vitrio';
const entry = scheme + '://app/index.html';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
};

async function serveRenderer(root, request, coversRoot, getItem) {
  const url = new URL(request.url);
  if (url.protocol !== scheme + ':' || url.host !== 'app' || url.username || url.password || url.search) {
    return new Response(null, { status: 404 });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405 });
  }
  const name = url.pathname;
  const art=name.match(/^\/art\/(poster|customPoster)\/([^/]+)$/);
  if(art&&getItem){
    const value=getItem(decodeURIComponent(art[2]))?.[art[1]];
    const match=value?.match(/^data:(image\/(?:png|jpeg));base64,(.+)$/);
    if(match)return new Response(Buffer.from(match[2],'base64'),{headers:{'content-type':match[1],'cache-control':'no-store'}});
  }
  const cover = coversRoot && name.startsWith('/covers/') && coverName(name.slice('/covers/'.length));
  const type = cover ? 'image/jpeg' : types[path.extname(name)];
  if (!cover && (!type || (name !== '/index.html' && !/^\/assets\/[a-z0-9_-]+\.(js|css|png)$/i.test(name)))) {
    return new Response(null, { status: 404 });
  }
  try {
    const source = await fs.readFile(cover ? path.join(coversRoot,cover) : path.join(root,name.slice(1)));
    return new Response(request.method === 'HEAD' ? null : source, {
      headers: { 'content-type': type, 'x-content-type-options': 'nosniff' },
    });
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return new Response(null, { status: 404 });
    throw error;
  }
}

module.exports = { scheme, entry, serveRenderer };
