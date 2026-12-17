/**
 * Wedding Moments — saves guests' full-size photos into your Google Drive.
 *
 * Folders it creates in your Drive:
 *   Wedding Moments/
 *     ├─ Qawwali Night/
 *     └─ Reception/
 *
 * SETUP (once):
 *   1. Go to https://script.google.com → New project. Replace the code with this file.
 *   2. In the toolbar, pick the function "setup" and click Run. Approve the permissions
 *      Google asks for (it needs access to your Drive). It creates the folders.
 *   3. Deploy → New deployment → type "Web app".
 *        Execute as:    Me
 *        Who has access: Anyone
 *      Click Deploy and copy the Web app URL (ends in /exec).
 *   4. Put that URL in index.html as DRIVE_UPLOAD_URL.
 *
 * If you change this code later: Deploy → Manage deployments → edit (pencil)
 * → Version: New version → Deploy. The URL stays the same.
 */

// Must match ADMIN_PASSWORD in index.html. Needed to move photos to the Drive trash.
const ADMIN_KEY = 'wedding2025';

const ROOT_FOLDER_NAME = 'Wedding Moments';
const EVENTS = {
  qawwali: 'Qawwali Night',
  reception: 'Reception',
};
const MAX_BYTES = 30 * 1024 * 1024; // 30 MB per photo (originals)
// Allowed photo types and the file extension each gets in Drive
const TYPES = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/webp': 'webp',
};
const TIMEZONE = 'Asia/Dhaka';

/** Run once from the editor: creates the folders and remembers their IDs. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let root = findOrCreateFolder_(DriveApp.getRootFolder(), ROOT_FOLDER_NAME);
  props.setProperty('ROOT_ID', root.getId());
  Object.keys(EVENTS).forEach(key => {
    const folder = findOrCreateFolder_(root, EVENTS[key]);
    props.setProperty('FOLDER_' + key, folder.getId());
  });
  Logger.log('Folders ready: ' + root.getUrl());
}

/** Uploads ({action:'upload'}) and moving to trash ({action:'trash'}). */
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.action === 'upload') return json_(upload_(body));
    if (body.action === 'trash') return json_(trash_(body));
    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

/** Returns one wedding photo as base64, for the admin ZIP download. */
function doGet(e) {
  try {
    const id = e.parameter.id;
    if (!id) return json_({ ok: true, service: 'wedding-moments' });
    const file = DriveApp.getFileById(id);
    if (!isWeddingFile_(file)) return json_({ ok: false, error: 'not found' });
    const blob = file.getBlob();
    return json_({ ok: true, ext: TYPES[blob.getContentType()] || 'jpg', data: Utilities.base64Encode(blob.getBytes()) });
  } catch (err) {
    return json_({ ok: false, error: 'not found' });
  }
}

function upload_(body) {
  if (!EVENTS[body.event]) throw new Error('bad event');
  const ext = TYPES[body.mime];
  if (!ext) throw new Error('bad type');
  const bytes = Utilities.base64Decode(String(body.data || ''));
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('bad size');
  if (ext === 'jpg' && ((bytes[0] & 0xff) !== 0xff || (bytes[1] & 0xff) !== 0xd8)) throw new Error('not a jpeg');

  const guest = String(body.name || 'Guest').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 40) || 'Guest';
  const ts = Number(body.timestamp) || Date.now();
  const stamp = Utilities.formatDate(new Date(ts), TIMEZONE, 'yyyy-MM-dd_HH-mm-ss');
  const fileName = `${guest}_${stamp}.${ext}`;

  const folder = eventFolder_(body.event);
  const file = folder.createFile(Utilities.newBlob(bytes, body.mime === 'image/jpg' ? 'image/jpeg' : body.mime, fileName));
  file.setDescription(`Taken by ${guest} at ${EVENTS[body.event]}`);
  try {
    // So guests can download their photo from the app
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    // Some accounts don't allow link sharing; the photo is still saved.
  }
  return { ok: true, id: file.getId() };
}

function trash_(body) {
  if (body.key !== ADMIN_KEY) throw new Error('not allowed');
  const ids = Array.isArray(body.ids) ? body.ids.slice(0, 500) : [];
  let trashed = 0;
  ids.forEach(id => {
    try {
      const file = DriveApp.getFileById(id);
      // Only ever touch files inside the wedding folders
      if (isWeddingFile_(file)) { file.setTrashed(true); trashed++; }
    } catch (err) { /* already gone */ }
  });
  return { ok: true, trashed };
}

function eventFolder_(key) {
  const id = PropertiesService.getScriptProperties().getProperty('FOLDER_' + key);
  if (!id) throw new Error('run setup() first');
  return DriveApp.getFolderById(id);
}

function isWeddingFile_(file) {
  const props = PropertiesService.getScriptProperties();
  const allowed = Object.keys(EVENTS).map(k => props.getProperty('FOLDER_' + k));
  const parents = file.getParents();
  while (parents.hasNext()) {
    if (allowed.indexOf(parents.next().getId()) !== -1) return true;
  }
  return false;
}

function findOrCreateFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
