const { randomBytes, scrypt, createCipheriv, createDecipheriv } = require('node:crypto');
const { promisify } = require('node:util');

const derive = promisify(scrypt);
const API_KEYS = Object.freeze(['tmdb','omdb','malClient','malSecret','igdbClient','igdbSecret','googlebooks']);
const API_BACKUP_LIMIT = 96 * 1024;
const FORMAT = 'vitrio-api-keys';
const VERSION = 1;
const header = Buffer.from(FORMAT + ':' + VERSION);

function validateBackupPassword(password) {
  if (typeof password !== 'string' || password.trim().length < 12 || password.length > 256) {
    throw Error('Usa una contraseña de entre 12 y 256 caracteres.');
  }
}

function decode(value, size) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw Error('Archivo de claves inválido.');
  const buffer = Buffer.from(value,'base64');
  if ((size && buffer.length !== size) || buffer.toString('base64') !== value) throw Error('Archivo de claves inválido.');
  return buffer;
}

function collectApiKeys(secrets) {
  return Object.fromEntries(API_KEYS.map(name => [name,secrets.get(name)]).filter(([,value]) => typeof value === 'string' && value.length));
}

function validateKeys(values) {
  if (!values || typeof values !== 'object' || Array.isArray(values) ||
      Object.entries(values).some(([name,value]) => !API_KEYS.includes(name) || typeof value !== 'string' || !value.trim() || value.length > 2000)) {
    throw Error('El respaldo contiene claves de API no compatibles.');
  }
  if (!Object.keys(values).length) throw Error('No hay claves de API para transferir.');
  return values;
}

function derivedKey(password,salt) {
  return derive(password,salt,32,{ N:2**17,r:8,p:1,maxmem:160*1024*1024 });
}

async function encryptApiKeys(values,password) {
  validateBackupPassword(password);
  validateKeys(values);
  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  const key = await derivedKey(password,salt);
  const plaintext = Buffer.from(JSON.stringify(values),'utf8');
  try {
    const cipher = createCipheriv('aes-256-gcm',key,nonce,{authTagLength:16});
    cipher.setAAD(header);
    const ciphertext = Buffer.concat([cipher.update(plaintext),cipher.final()]);
    return JSON.stringify({format:FORMAT,version:VERSION,salt:salt.toString('base64'),nonce:nonce.toString('base64'),
      tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')});
  } finally {
    key.fill(0);
    plaintext.fill(0);
  }
}

async function decryptApiKeys(text,password) {
  validateBackupPassword(password);
  if (typeof text !== 'string' || Buffer.byteLength(text) > API_BACKUP_LIMIT) throw Error('Archivo de claves inválido.');
  let envelope;
  try { envelope = JSON.parse(text); } catch { throw Error('Archivo de claves inválido.'); }
  if (envelope?.format !== FORMAT || envelope.version !== VERSION) throw Error('Elige un archivo de claves exportado por Vitrio.');
  const salt = decode(envelope.salt,16);
  const nonce = decode(envelope.nonce,12);
  const tag = decode(envelope.tag,16);
  const ciphertext = decode(envelope.ciphertext);
  const key = await derivedKey(password,salt);
  let first;
  let last;
  let plaintext;
  try {
    const decipher = createDecipheriv('aes-256-gcm',key,nonce,{authTagLength:16});
    decipher.setAAD(header);
    decipher.setAuthTag(tag);
    first = decipher.update(ciphertext);
    last = decipher.final();
    plaintext = Buffer.concat([first,last]);
    return validateKeys(JSON.parse(plaintext.toString('utf8')));
  } catch {
    throw Error('La contraseña es incorrecta o el archivo está dañado.');
  } finally {
    key.fill(0);
    first?.fill(0);
    last?.fill(0);
    plaintext?.fill(0);
  }
}

function applyApiKeys(secrets,values) {
  const malChanged = ['malClient','malSecret'].some(name => Object.hasOwn(values,name) && (secrets.get(name) || '') !== values[name]);
  secrets.setMany(malChanged ? {...values,malToken:null} : values);
  return malChanged;
}

module.exports = { API_KEYS,API_BACKUP_LIMIT,validateBackupPassword,collectApiKeys,encryptApiKeys,decryptApiKeys,applyApiKeys };
